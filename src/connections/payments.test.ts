import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PreviewBrowser, UiToolDefinition } from '@punyts/statenet/stateui';
import { CallLimits, Connections, LeavePages, MemoryEdgeRecords, SecretBox, fixedTemplates, httpEffect, stripeSignatureOf, templateOf } from '@punyts/statenet/edge';
import type { TestDatabase } from '@punyts/statenet-pg/testing';
import { edgeTestDatabase } from '../testing/testDb.js';
import { startPgEdge } from '../backend.js';
import type { RunningPgEdge } from '../backend.js';
import { TEST_SYSTEM_SEED } from '../testing/product.js';

const WORKSPACE = '00000000-0000-4000-8000-0000000000d1';
const USER = '00000000-0000-4000-8000-0000000000d2';
const LOCAL = { allowHttp: true, allowPrivate: true };
const SECRET_KEY = 'a-test-secret-key-of-length';
/** Stripe as a template record: its signature scheme is data (timestamp-body, the t and v1 pairs), no adapter */
const stripe = templateOf({
    name: 'stripe',
    title: 'Stripe',
    summary: "Take a payment on Stripe's own checkout page, and hear when it is paid, failed or refunded",
    purposes: ['take a card payment', 'checkout for an order', 'payments and refunds', 'sell tickets or bookings online'],
    baseUrl: 'https://api.stripe.com',
    auth: { kind: 'key', in: 'header', name: 'Authorization', prefix: 'Bearer ' },
    leaveHosts: ['checkout.stripe.com'],
    endpoints: [
        {
            // A Checkout Session for one payment record: amount in the currency's minor unit (cents), payment the
            // record's key, of the record it is for; the person comes back to a screen of the app either way
            name: 'checkout',
            method: 'POST',
            path: '/v1/checkout/sessions',
            bodyKind: 'form',
            body: {
                mode: 'payment',
                'line_items[0][quantity]': '1',
                'line_items[0][price_data][currency]': '{currency}',
                'line_items[0][price_data][unit_amount]': '{amount}',
                'line_items[0][price_data][product_data][name]': '{title}',
                client_reference_id: '{payment}',
                'metadata[payment]': '{payment}',
                'metadata[for]': '{for}',
                'payment_intent_data[metadata][payment]': '{payment}',
                'payment_intent_data[metadata][for]': '{for}',
                success_url: '{app.page}/screens/{back}',
                cancel_url: '{app.page}/screens/{cancel}'
            },
            map: { providerId: '$.id' },
            leave: 'url'
        },
        {
            name: 'payment',
            method: 'GET',
            path: '/v1/checkout/sessions/{providerId}',
            map: {
                providerId: '$.id',
                amount: '$.amount_total / 100',
                currency: '$.currency',
                state: "$.payment_status == 'paid' || $.payment_status == 'no_payment_required' ? 'paid' : ($.status == 'expired' ? 'failed' : 'pending')",
                for: '$.metadata.for'
            }
        }
    ],
    hooks: [
        {
            // Each event of a payment the app started merges into its payment record, by the record's key, only
            // when it moves the state forward (pending, then paid or failed, then refunded): Stripe sends events in
            // any order and again, so a late or repeated one changes nothing, and paidAt stays the first
            name: 'payments',
            check: { kind: 'hmac', header: 'Stripe-Signature', algorithm: 'sha256', encoding: 'hex', signs: 'timestamp-body', pairs: { timestamp: 't', signature: 'v1' } },
            deliver: {
                kind: 'dataset',
                dataset: 'payments',
                when: "$.data.object.metadata.payment != null && includes(['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed', 'checkout.session.expired', 'charge.refunded'], $.type) && ($.type != 'charge.refunded' || $.data.object.amount_refunded == $.data.object.amount)",
                key: '$.data.object.metadata.payment',
                forward: { field: 'state', rank: { pending: 0, paid: 1, failed: 1, refunded: 2 } },
                map: {
                    state: "$.type == 'charge.refunded' ? 'refunded' : ($.type == 'checkout.session.async_payment_failed' || $.type == 'checkout.session.expired' ? 'failed' : ($.data.object.payment_status == 'paid' ? 'paid' : 'pending'))",
                    providerId: "$.type == 'charge.refunded' ? null : $.data.object.id",
                    amount: "$.type == 'charge.refunded' ? null : $.data.object.amount_total / 100",
                    currency: '$.data.object.currency',
                    for: '$.data.object.metadata.for',
                    paidAt: "$.type != 'charge.refunded' && $.data.object.payment_status == 'paid' ? now() : null"
                }
            }
        }
    ],
    secret: "A restricted key of your Stripe account (dashboard.stripe.com, Developers, API keys) that may write Checkout Sessions; a test key (rk_test_ or sk_test_) until you go live. Then add a webhook endpoint at the payments hook's address, with the events checkout.session.completed, checkout.session.async_payment_succeeded, checkout.session.async_payment_failed, checkout.session.expired and charge.refunded, and give the hook its signing secret (whsec_)"
});
if (stripe === undefined) throw new Error('no stripe template');
const templates = fixedTemplates([stripe]);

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

        it('should merge a Stripe-signed completed checkout into the payment record of its key, and no late or repeated event after it', async () => {
            // Arrange
            const made = await magnetic.connections.create(aliceId, aliceId, { name: 'stripe', baseUrl: 'https://api.stripe.com', auth: stripe.auth });
            const input = stripe.hooks?.find((hook) => hook.name === 'payments');
            if (input === undefined) throw new Error('no payments hook');
            const hook = await magnetic.connections.setHook(made.id, input);
            await magnetic.connections.setHookSecret(made.id, hook.id, 'whsec_test');
            const body = JSON.stringify({ id: 'evt_1', type: 'checkout.session.completed', data: { object: { id: 'cs_1', amount_total: 1250, currency: 'eur', payment_status: 'paid', metadata: { payment: 'p1', for: 'orders.o7' } } } });
            const post = (signature: string, sent = body) => fetch(`${magnetic.origin}/hooks/${hook.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Stripe-Signature': signature }, body: sent });
            const late = JSON.stringify({ id: 'evt_0', type: 'checkout.session.completed', data: { object: { id: 'cs_1', amount_total: 1250, currency: 'eur', payment_status: 'unpaid', metadata: { payment: 'p1', for: 'orders.o7' } } } });
            const read = async (): Promise<Record<string, unknown>> => {
                const found = (await tool(tools, 'ui_data_query', { dataset: 'payments' })) as { records?: { key: string; record: Record<string, unknown> }[] };
                return found.records?.find((each) => each.key === 'p1')?.record ?? {};
            };

            // Act
            const forged = await post(stripeSignatureOf(body, 'whsec_other'));
            const answer = await post(stripeSignatureOf(body, 'whsec_test'));
            let record: Record<string, unknown> = {};
            for (let tries = 0; tries < 50 && record['state'] !== 'paid'; tries++) {
                await new Promise((resolve) => setTimeout(resolve, 100));
                record = await read();
            }
            const lateAnswer = await post(stripeSignatureOf(late, 'whsec_test'), late);
            const repeated = await post(stripeSignatureOf(body, 'whsec_test'));
            await new Promise((resolve) => setTimeout(resolve, 1500));
            const after = await read();

            // Assert
            expect(forged.status).toBe(401);
            expect(answer.status).toBe(200);
            expect(record).toMatchObject({ title: 'Tea', amount: 12.5, currency: 'eur', state: 'paid', providerId: 'cs_1', for: 'orders.o7' });
            expect(typeof record['paidAt']).toBe('string');
            expect(lateAnswer.status).toBe(200);
            expect(repeated.status).toBe(200);
            expect(after).toMatchObject({ state: 'paid', paidAt: record['paidAt'] });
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
