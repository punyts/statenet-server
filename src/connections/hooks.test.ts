import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PreviewBrowser, UiToolDefinition } from '@punyts/statenet/stateui';
import { SEED_OWNERS, seedDirOf } from '@punyts/statenet';
import { HOOK_EVENTS_PER_MINUTE, MAX_HOOK_BYTES } from '@punyts/stateui-app/core';
import { callPages, connectionTools, fixedTemplates, templateOf } from '@punyts/statenet/edge';
import type { TestDatabase } from '@punyts/statenet-pg/testing';
import { edgeTestDatabase } from '../testing/testDb.js';
import { startPgEdge } from '../backend.js';
import type { RunningPgEdge } from '../backend.js';
import { TEST_SYSTEM_SEED } from '../testing/product.js';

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

const sign = (secret: string, body: string): string => `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;

/** The library's connection templates, the records of its seed (this server installs no seed owner: starter none) */
function libraryTemplates(): ReturnType<typeof fixedTemplates> {
    const part = JSON.parse(readFileSync(join(seedDirOf(SEED_OWNERS.library), 'data', 'universal.connection.templates.json'), 'utf8')) as { data: { records: Record<string, unknown> } };
    return fixedTemplates(Object.values(part.data.records).flatMap((record) => templateOf(record) ?? []));
}

describe('Hooks, headers, pages, person scope and templates of connections', () => {
    let test: TestDatabase;
    let api: Server;
    let apiUrl = '';
    let magnetic: RunningPgEdge;
    let aliceId = '';
    let tools: readonly UiToolDefinition[];
    const seen: { url: string; auth?: string; tenant?: string }[] = [];

    beforeAll(async () => {
        api = createServer((request, response) => {
            const url = new URL(request.url ?? '/', 'http://localhost');
            seen.push({ url: url.pathname + url.search, auth: request.headers['authorization'] as string, tenant: request.headers['x-tenant'] as string });
            const cursor = url.searchParams.get('cursor');
            const page = cursor === null ? { items: [{ title: 'a' }], next: 'c2' } : { items: [{ title: 'b' }], next: null };
            response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(page));
        });
        await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve));
        apiUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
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
            secretKey: 'a-test-secret-key-of-length',
            connectionGuard: { allowHttp: true, allowPrivate: true }
        });
        const signedIn = await fetch(`${magnetic.origin}/signin/dev`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'user=alice', redirect: 'manual' });
        const cookie = (signedIn.headers.get('set-cookie') ?? '').split(';')[0] as string;
        aliceId = (await magnetic.sessions.find(cookie.split('=')[1] as string))?.userId as string;
        tools = magnetic.toolsOf(await magnetic.workspaces.get(aliceId));
        await tool(tools, 'ui_model_write', { model: 'order', operations: [{ op: 'set', field: 'total', type: 'number' }, { op: 'set', field: 'who', type: 'string' }] });
        await tool(tools, 'ui_data_write', { dataset: 'orders', model: 'order', operations: [{ op: 'set', path: 'seed', value: { total: 0, who: 'seed' } }] });
    }, 60_000);

    afterAll(async () => {
        await magnetic.stop();
        await test.drop();
        await new Promise((resolve) => api.close(resolve));
    });

    it('should keep a signed request, answer 200, and deliver it as a mapped record of the dataset', async () => {
        // Arrange
        const shop = await magnetic.connections.create(aliceId, aliceId, { name: 'shop', baseUrl: apiUrl, auth: { kind: 'none' } });
        const hook = await magnetic.connections.setHook(shop.id, {
            name: 'orders',
            check: { kind: 'hmac', header: 'X-Signature', algorithm: 'sha256', encoding: 'hex', prefix: 'sha256=' },
            deliver: { kind: 'dataset', dataset: 'orders', map: { total: '$.amount', who: '$.customer.name' }, key: "'o' + $.id" }
        });
        await magnetic.connections.setHookSecret(shop.id, hook.id, 'hook-secret');
        const body = JSON.stringify({ id: 41, amount: 12.5, customer: { name: 'Ana' } });

        // Act
        const answer = await fetch(`${magnetic.origin}/hooks/${hook.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Signature': sign('hook-secret', body) }, body });
        const again = await fetch(`${magnetic.origin}/hooks/${hook.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Signature': sign('hook-secret', body) }, body });
        let records: Record<string, unknown> = {};
        for (let tries = 0; tries < 50 && records['o41'] === undefined; tries++) {
            await new Promise((resolve) => setTimeout(resolve, 100));
            const found = (await tool(tools, 'ui_data_query', { dataset: 'orders' })) as { records?: { key: string; record: unknown }[] };
            records = Object.fromEntries((found.records ?? []).map((each) => [each.key, each.record]));
        }

        // Assert
        expect(hook.id).toMatch(/^h[A-Za-z0-9_-]{30,}$/);
        expect(answer.status).toBe(200);
        expect(await answer.json()).toEqual({ received: true });
        expect(await again.json()).toEqual({ received: true, again: true });
        expect(records['o41']).toMatchObject({ total: 12.5, who: 'Ana' });
    });

    it('should refuse a wrong signature, an unknown hook, a GET and a body over the cap, and take a signed request after a flood of unsigned ones', async () => {
        // Arrange
        const shop = await magnetic.connections.create(aliceId, aliceId, { name: 'shop-two', baseUrl: apiUrl, auth: { kind: 'none' } });
        const hook = await magnetic.connections.setHook(shop.id, { name: 'orders', check: { kind: 'token', header: 'X-Token' }, deliver: { kind: 'dataset', dataset: 'orders' } });
        await magnetic.connections.setHookSecret(shop.id, hook.id, 'token-value');
        const post = (id: string, headers: Record<string, string>, body: string) => fetch(`${magnetic.origin}/hooks/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body });

        // Act
        const wrong = await post(hook.id, { 'X-Token': 'not-it' }, '{}');
        const unknown = await post(`h${'x'.repeat(32)}`, { 'X-Token': 'token-value' }, '{}');
        const got = await fetch(`${magnetic.origin}/hooks/${hook.id}`);
        const big = await post(hook.id, { 'X-Token': 'token-value' }, JSON.stringify({ text: 'x'.repeat(MAX_HOOK_BYTES + 10) })).catch(() => ({ status: 413 }));
        // More unsigned requests than the hook takes a minute: refused by the check, they spend none of it
        for (let each = 0; each < HOOK_EVENTS_PER_MINUTE + 5; each++) await post(hook.id, { 'X-Token': 'not-it' }, '{}');
        const signed = await post(hook.id, { 'X-Token': 'token-value' }, '{"after":"flood"}');

        // Assert
        expect(wrong.status).toBe(401);
        expect(unknown.status).toBe(404);
        expect(got.status).toBe(405);
        expect(big.status).toBe(413);
        expect(signed.status).toBe(200);
    });

    it('should send a templated header with a named secret, read cursor pages and map the records', async () => {
        // Arrange
        const crm = await magnetic.connections.create(aliceId, aliceId, { name: 'crm', baseUrl: apiUrl, auth: { kind: 'none' }, headers: { Authorization: 'Token {secret.api}', 'X-Tenant': '{tenant}' } });
        await magnetic.connections.setNamedSecret(crm.id, 'api', 'named-value');
        await magnetic.connections.setEndpoint(crm.id, { name: 'items', method: 'GET', path: '/items', records: 'items', map: { name: '$.title' }, pages: { kind: 'cursor', param: 'cursor', next: 'next' } });
        const connection = (await magnetic.connections.byId(crm.id))!;
        seen.length = 0;

        // Act
        const pages = await callPages(magnetic.connections, connection, connection.endpoints[0]!, { tenant: 'acme' }, { guard: { allowHttp: true, allowPrivate: true } });

        // Assert
        expect(pages).toHaveLength(2);
        expect(seen.map((each) => each.url)).toEqual(['/items', '/items?cursor=c2']);
        expect(seen.every((each) => each.auth === 'Token named-value' && each.tenant === 'acme')).toBe(true);
        expect(connection.secretNames).toEqual(['api']);
    });

    it("should give a person their own connection over the workspace's of the same name, and others the workspace's", async () => {
        // Arrange
        const org = aliceId;
        await magnetic.connections.create(org, aliceId, { name: 'mail', baseUrl: 'https://shared.example', auth: { kind: 'none' } });
        await magnetic.connections.create(org, aliceId, { name: 'mail', baseUrl: 'https://alice.example', auth: { kind: 'none' }, person: aliceId });

        // Act
        const hers = await magnetic.connections.get(org, 'mail', aliceId);
        const others = await magnetic.connections.get(org, 'mail', 'someone-else');
        const workspace = await magnetic.connections.get(org, 'mail');

        // Assert
        expect(hers?.baseUrl).toBe('https://alice.example');
        expect(others?.baseUrl).toBe('https://shared.example');
        expect(workspace?.baseUrl).toBe('https://shared.example');
    });

    it('should list templates to the agent and take one with its endpoints and hooks, never a secret', async () => {
        // Arrange
        const agentTools = connectionTools(magnetic.connections, aliceId, aliceId, async () => true, { templates: libraryTemplates() });

        // Act
        const listed = await tool(agentTools, 'connection_templates', { query: 'issues' });
        const taken = await tool(agentTools, 'connection_take', { template: 'github', name: 'gh' });
        const made = await magnetic.connections.get(aliceId, 'gh');

        // Assert
        expect(JSON.stringify(listed)).toContain('github');
        expect(taken).toMatchObject({ connection: 'gh' });
        expect(made?.template).toBe('github');
        expect(made?.endpoints.length).toBeGreaterThan(0);
        expect(made?.hooks.length).toBeGreaterThan(0);
        expect(made?.keySet).toBe(false);
    });
});
