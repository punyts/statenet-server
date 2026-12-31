import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PreviewBrowser, UiToolDefinition } from '@punyts/statenet/stateui';
import { SEED_OWNERS, seedDirOf } from '@punyts/statenet';
import { CallLimits } from '@punyts/stateui-app/core';
import { Connections, LeavePages, MemoryEdgeRecords, SecretBox, fixedTemplates, httpEffect, stripeSignatureOf, templateOf } from '@punyts/statenet/edge';
import type { TestDatabase } from '@punyts/statenet-pg/testing';
import { edgeTestDatabase } from '../testing/testDb.js';
import { startPgEdge } from '../backend.js';
import type { RunningPgEdge } from '../backend.js';
import { TEST_SYSTEM_SEED } from '../testing/product.js';

const WORKSPACE = '00000000-0000-4000-8000-0000000000d1';
const USER = '00000000-0000-4000-8000-0000000000d2';
const LOCAL = { allowHttp: true, allowPrivate: true };
const SECRET_KEY = 'a-test-secret-key-of-length';
/** Stripe as the library's template record (universal.connection.templates, statenet's seed): its signature scheme, checkout and hook are data */
const templates = (() => {
    const part = JSON.parse(readFileSync(join(seedDirOf(SEED_OWNERS.library), 'data', 'universal.connection.templates.json'), 'utf8')) as { data: { records: Record<string, unknown> } };
    return fixedTemplates(Object.values(part.data.records).flatMap((record) => templateOf(record) ?? []));
})();
const stripe = await templates.named('stripe');
if (stripe === undefined) throw new Error('no stripe template in the library');

const silent = { info: () => undefined };
const noClient: PreviewBrowser = {
    open: async () => ({ rendered: false }),
    screenshot: async () => {
        throw new Error('no browser in this test');
    },
    interact: async () => {
        throw new Error('no browser in this test');
    },
    rendered: async () => {
        throw new Error('no browser in this test');
    },
    closePage: async () => undefined,
    close: async () => undefined
};

async function tool(tools: readonly UiToolDefinition[], name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const outcome = await tools.find((candidate) => candidate.name === name)?.run(args as never);
    if (outcome === undefined || outcome.isError) throw new Error(`${name}: ${JSON.stringify(outcome?.body)}`);
    return outcome.body as Record<string, unknown>;
}

/** A stand-in for Stripe's API: what each request asked, and a Checkout Session for each */
let api: Server;
let apiUrl = '';
const seen: { method: string; url: string; authorization?: string; body: string }[] = [];

beforeAll(async () => {
    api = createServer((request, response) => {
        let body = '';
        request.on('data', (chunk) => (body += chunk));
        request.on('end', () => {
            seen.push({ method: request.method ?? '', url: request.url ?? '', authorization: request.headers.authorization as string, body });
            if (request.url === '/v1/checkout/sessions') {
                response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ id: 'cs_1', object: 'checkout.session', url: 'https://checkout.stripe.com/c/pay/cs_1', payment_status: 'unpaid' }));
                return;
            }
            response.writeHead(404, { 'Content-Type': 'application/json' }).end('{}');
        });
    });
    await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve));
    apiUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
});

afterAll(async () => {
    await new Promise((resolve) => api.close(resolve));
});

describe('Payments through the Stripe template', () => {
    it("should create a Checkout Session with the app's page for return and answer a path that leaves for its page", async () => {
        // Arrange
        const box = new SecretBox(SECRET_KEY);
        const connections = new Connections(new MemoryEdgeRecords(), box, LOCAL);
        const made = await connections.create(WORKSPACE, USER, { name: 'stripe', baseUrl: apiUrl, auth: stripe.auth, template: 'stripe' });
        await connections.setSecret(made.id, 'key', 'sk_test_123');
        for (const endpoint of stripe.endpoints ?? []) await connections.setEndpoint(made.id, endpoint);
        const leave = new LeavePages(box, templates);
        const effect = httpEffect({ connections, workspaceId: WORKSPACE, appId: 'shop', limits: new CallLimits(), report: () => undefined, guard: LOCAL, page: 'https://magnetic.test/apps/shop', leave });
        const params = { payment: 'p1', for: 'orders.o7', amount: 1250, currency: 'eur', title: 'Tea', back: 'paid', cancel: 'bag', 'app.page': 'https://evil.example' };

        // Act
        const answer = (await effect({ connection: 'stripe', endpoint: 'checkout', params }, { signal: new AbortController().signal })) as { value: { providerId: string; leave: string } };
        const form = new URLSearchParams(seen[0]?.body);
        const noLeave = httpEffect({ connections, workspaceId: WORKSPACE, appId: 'shop', limits: new CallLimits(), report: () => undefined, guard: LOCAL, page: 'https://magnetic.test/apps/shop' });
        const refused = await noLeave({ connection: 'stripe', endpoint: 'checkout', params }, { signal: new AbortController().signal }).catch((error: Error) => error.message);

        // Assert
        expect(seen[0]).toMatchObject({ method: 'POST', url: '/v1/checkout/sessions', authorization: 'Bearer sk_test_123' });
        expect(form.get('mode')).toBe('payment');
        expect(form.get('line_items[0][price_data][unit_amount]')).toBe('1250');
        expect(form.get('metadata[payment]')).toBe('p1');
        expect(form.get('payment_intent_data[metadata][payment]')).toBe('p1');
        expect(form.get('success_url')).toBe('https://magnetic.test/apps/shop/screens/paid');
        expect(form.get('cancel_url')).toBe('https://magnetic.test/apps/shop/screens/bag');
        expect(answer.value.providerId).toBe('cs_1');
        expect(answer.value.leave).toMatch(/^\/leave\/[A-Za-z0-9._-]+$/);
        expect(answer.value.leave).not.toContain('cs_1');
        expect(refused).toMatch(/cannot send a person/);
    });

    describe('over HTTP', () => {
        let test: TestDatabase;
        let magnetic: RunningPgEdge;
        let aliceId = '';
        let tools: readonly UiToolDefinition[];

        beforeAll(async () => {
            test = await edgeTestDatabase();
            magnetic = await startPgEdge({
                systemSeed: TEST_SYSTEM_SEED,
                database: test.db,
                host: '127.0.0.1',
                port: 0,
                report: silent,
                devUsers: ['alice'],
                starter: 'none',
                browser: noClient,
                secretKey: SECRET_KEY,
                connectionGuard: LOCAL
            });
            const signedIn = await fetch(`${magnetic.origin}/signin/dev`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'user=alice', redirect: 'manual' });
            const cookie = (signedIn.headers.get('set-cookie') ?? '').split(';')[0] as string;
            aliceId = (await magnetic.sessions.find(cookie.split('=')[1] as string))?.userId as string;
            tools = magnetic.toolsOf(await magnetic.workspaces.get(aliceId));
            await tool(tools, 'ui_model_write', {
                model: 'payment',
                operations: [
                    { op: 'set', field: 'title', type: 'string' },
                    { op: 'set', field: 'amount', type: 'number' },
                    { op: 'set', field: 'currency', type: 'string' },
                    { op: 'set', field: 'state', type: 'string' },
                    { op: 'set', field: 'reported', type: 'string' },
                    { op: 'set', field: 'refunded', type: 'number' },
                    { op: 'set', field: 'for', type: 'string' },
                    { op: 'set', field: 'providerId', type: 'string' },
                    { op: 'set', field: 'paidAt', type: 'string' }
                ]
            });
            await tool(tools, 'ui_data_write', { dataset: 'payments', model: 'payment', operations: [{ op: 'set', path: 'p1', value: { title: 'Tea', amount: 12.5, currency: 'eur', state: 'pending', for: 'orders.o7' } }] });
        }, 60_000);

        afterAll(async () => {
            await magnetic.stop();
            await test.drop();
        });

        it('should merge what a Stripe-signed event reports into the payment record of its key, and leave its state to the logic', async () => {
            // Arrange
            const made = await magnetic.connections.create(aliceId, aliceId, { name: 'stripe', baseUrl: 'https://api.stripe.com', auth: stripe.auth });
            const input = stripe.hooks?.find((hook) => hook.name === 'payments');
            if (input === undefined) throw new Error('no payments hook');
            const hook = await magnetic.connections.setHook(made.id, input);
            await magnetic.connections.setHookSecret(made.id, hook.id, 'whsec_test');
            const body = JSON.stringify({ id: 'evt_1', type: 'checkout.session.completed', data: { object: { id: 'cs_1', amount_total: 1250, currency: 'eur', payment_status: 'paid', metadata: { payment: 'p1', for: 'orders.o7' } } } });
            const post = (signature: string, sent = body) => fetch(`${magnetic.origin}/hooks/${hook.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Stripe-Signature': signature }, body: sent });
            const refund = JSON.stringify({ id: 'evt_2', type: 'charge.refunded', data: { object: { id: 'ch_1', amount: 1250, amount_refunded: 1250, currency: 'eur', metadata: { payment: 'p1', for: 'orders.o7' } } } });
            const read = async (): Promise<Record<string, unknown>> => {
                const found = (await tool(tools, 'ui_data_query', { dataset: 'payments' })) as { records?: { key: string; record: Record<string, unknown> }[] };
                return found.records?.find((each) => each.key === 'p1')?.record ?? {};
            };

            // Act
            const forged = await post(stripeSignatureOf(body, 'whsec_other'));
            const answer = await post(stripeSignatureOf(body, 'whsec_test'));
            let record: Record<string, unknown> = {};
            for (let tries = 0; tries < 50 && record['reported'] !== 'paid'; tries++) {
                await new Promise((resolve) => setTimeout(resolve, 100));
                record = await read();
            }
            const refundAnswer = await post(stripeSignatureOf(refund, 'whsec_test'), refund);
            let after: Record<string, unknown> = {};
            for (let tries = 0; tries < 50 && after['reported'] !== 'refunded'; tries++) {
                await new Promise((resolve) => setTimeout(resolve, 100));
                after = await read();
            }

            // Assert
            expect(forged.status).toBe(401);
            expect(answer.status).toBe(200);
            expect(record).toMatchObject({ title: 'Tea', amount: 12.5, currency: 'eur', state: 'pending', reported: 'paid', providerId: 'cs_1', for: 'orders.o7' });
            expect(refundAnswer.status).toBe(200);
            expect(after).toMatchObject({ amount: 12.5, reported: 'refunded', refunded: 12.5, providerId: 'cs_1', state: 'pending' });
        });

        it("should send a person from a leave path to the provider's page", async () => {
            // Arrange
            const path = await new LeavePages(new SecretBox(SECRET_KEY), templates).pathFor('https://checkout.stripe.com/c/pay/cs_1', { name: 'stripe', template: 'stripe' });

            // Act
            const left = await fetch(`${magnetic.origin}${path}`, { redirect: 'manual' });
            const spoiled = await fetch(`${magnetic.origin}/leave/not-a-sealed-target`, { redirect: 'manual' });

            // Assert
            expect(left.status).toBe(303);
            expect(left.headers.get('location')).toBe('https://checkout.stripe.com/c/pay/cs_1');
            expect(spoiled.status).toBe(410);
        });
    });
});
