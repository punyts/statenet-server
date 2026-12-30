import { testWire } from '../testing/syncWire.js';
import { readGrant } from '@punyts/state-sync/authority';
import type { PreviewBrowser, UiToolDefinition } from '@punyts/statenet/stateui';
import type { TestDatabase } from '@punyts/statenet-pg/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { StateGrants } from '@punyts/statenet/edge';
import { edgeTestDatabase } from '../testing/testDb.js';
import { editAccount, startTestEdge } from '../testing/edge.js';
import type { TestEdge } from '../testing/edge.js';
import { TEST_SYSTEM_SEED } from '../testing/product.js';

const noBrowser: PreviewBrowser = {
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

describe('Record and field rights of people using your apps (docs/design/statenet-record-field-rights.md)', () => {
    let database: TestDatabase;
    let magnetic: TestEdge;
    let grants: StateGrants;
    let alice: string;
    let aliceId: string;
    let bobId: string;

    const signIn = async (user: string): Promise<string> => {
        const response = await fetch(`${magnetic.origin}/signin/dev`, { method: 'POST', redirect: 'manual', headers: { Origin: magnetic.origin, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ user }).toString() });
        return (response.headers.get('set-cookie') ?? '').split(';')[0] as string;
    };
    const idOf = async (cookie: string): Promise<string> => (await magnetic.sessions.find(cookie.split('=')[1]))?.userId as string;
    /** A page, or a change as the page's request effect sends it, followed to the page its answer names */
    const page = async (path: string, cookie: string, form?: Record<string, string>): Promise<{ status: number; html: string }> => {
        if (form === undefined) {
            const response = await fetch(`${magnetic.origin}${path}`, { redirect: 'manual', headers: { Cookie: cookie, Origin: magnetic.origin } });
            return { status: response.status, html: await response.text() };
        }
        const response = await fetch(`${magnetic.origin}${path}`, {
            method: 'POST',
            redirect: 'manual',
            headers: { Cookie: cookie, Origin: magnetic.origin, Accept: 'application/json', 'Content-Type': 'application/json' },
            body: JSON.stringify(form)
        });
        const answer = (await response.json()) as { next?: string; message?: string };
        return answer.next === undefined ? { status: response.status, html: answer.message ?? '' } : page(answer.next, cookie);
    };
    let runs = 0;
    const address = (dataset = 'menu'): string => `${magnetic.owners.of(aliceId)}/data/${dataset}`;

    /** Bob's changes through his bound access, as his binding would send them: the result of each */
    const bobChanges = async (changes: ReadonlyArray<{ path: string; op: 'set' | 'delete' | 'merge'; value?: unknown }>, dataset = 'menu'): Promise<Array<string | undefined>> => {
        const access = await grants.boundAccess(bobId, aliceId, dataset);
        const authority = await magnetic.namespaceAt(address(dataset));
        if (authority === undefined) throw new Error('the dataset is not hosted');
        const received: Array<{ type: string; id?: string; result?: string }> = [];
        const wire = testWire();
        const run = String(++runs);
        const session = authority.connect({ send: (data) => received.push(wire.read(data)), close: () => undefined }, access);
        session.receive(wire.write({ type: 'hello', namespace: address(dataset).replaceAll('/', '.'), revision: 0, clientId: `bob-${Date.now()}`, protocol: 4 }));
        changes.forEach((change, index) => session.receive(wire.write({ type: 'change', change: { id: `c${run}-${index}`, ...change, base: authority.revision() } })));
        session.close();
        return changes.map((_, index) => received.find((message) => message.type === 'ack' && message.id === `c${run}-${index}`)?.result);
    };

    beforeAll(async () => {
        database = await edgeTestDatabase();
        magnetic = await startTestEdge({ systemSeed: TEST_SYSTEM_SEED, database: database.db, host: '127.0.0.1', port: 0, report: { info: () => undefined }, devUsers: ['alice', 'bob'], starter: 'none', browser: noBrowser, secretKey: 'a test secret key of some length' });
        grants = magnetic.stateGrants as StateGrants;
        alice = await signIn('alice');
        aliceId = await idOf(alice);
        bobId = await idOf(await signIn('bob'));
        await editAccount(magnetic, bobId, { email: 'bob@example.test', emailVerified: true });
        const tools = magnetic.toolsOf(await magnetic.workspaces.get(aliceId));
        await tool(tools, 'ui_model_write', { model: 'item', operations: [{ op: 'set', field: 'name', type: 'string', required: true }, { op: 'set', field: 'price', type: 'number' }] });
        await tool(tools, 'ui_data_write', { dataset: 'menu', model: 'item', operations: [{ op: 'set', path: 'tea', value: { name: 'Tea', price: 3 } }] });
    }, 60_000);

    afterAll(async () => {
        await magnetic.stop();
        await database.drop();
    });

    it('should let Bob change only the field the Data page gave him on a dataset people only read, and take it back', async () => {
        // Arrange
        await page('/settings/data', alice, { w: aliceId, do: 'setting', dataset: 'menu', rights: 'read', days: '7' });

        // Act
        const before = await bobChanges([{ path: '$.data.records.tea.price', op: 'set', value: 4 }]);
        const given = await page('/settings/data', alice, { w: aliceId, do: 'give', dataset: 'menu', who: 'person', email: 'bob@example.test', key: '', field: 'price', right: 'write' });
        const after = await bobChanges([
            { path: '$.data.records.tea.price', op: 'set', value: 5 },
            { path: '$.data.records.tea', op: 'set', value: { name: 'Green tea', price: 5 } },
            { path: '$.data.records.tea', op: 'delete' }
        ]);
        const id = (await grants.datasetRights(aliceId, 'menu'))[0]?.id ?? '';
        const taken = await page('/settings/data', alice, { w: aliceId, do: 'remove', id });
        const afterTaken = await bobChanges([{ path: '$.data.records.tea.price', op: 'set', value: 6 }]);

        // Assert
        expect(before).toEqual(['rejected']);
        expect(given.html).toContain('The right on menu is given.');
        expect(given.html).toContain('may change field price of every record');
        expect(given.html).toContain('"rights":"read"');
        expect(after).toEqual(['applied', 'rejected', 'rejected']);
        expect((await magnetic.namespaceAt(address()))?.get('$.data.records.tea')).toEqual({ name: 'Tea', price: 5 });
        expect(taken.html).toContain('The right on menu is taken back.');
        expect(afterTaken).toEqual(['rejected']);
    }, 30_000);

    it('should refuse a right on a field the model does not have, and keep a request when a change asks for more than the right', async () => {
        // Arrange
        await page('/settings/data', alice, { w: aliceId, do: 'setting', dataset: 'menu', rights: 'request', days: '7' });
        await page('/settings/data', alice, { w: aliceId, do: 'give', dataset: 'menu', who: 'person', email: 'bob@example.test', key: 'tea', field: 'price', right: 'write' });

        // Act
        const unknown = await page('/settings/data', alice, { w: aliceId, do: 'give', dataset: 'menu', who: 'person', email: 'bob@example.test', key: '', field: 'colour', right: 'write' });
        const results = await bobChanges([
            { path: '$.data.records.tea.price', op: 'set', value: 7 },
            { path: '$.data.records.tea', op: 'set', value: { name: 'Black tea', price: 8 } }
        ]);

        // Assert
        expect(unknown.status).toBe(400);
        expect(unknown.html).toBe('Choose who, a right, and a record key or a field the dataset has.');
        expect(results).toEqual(['applied', 'requested']);
        expect((await magnetic.namespaceAt(address()))?.get('$.data.records.tea')).toEqual({ name: 'Tea', price: 7 });
    }, 30_000);

    it('should give whoever adds a record a right to change it while people may not write the dataset, once', async () => {
        // Arrange
        await page('/settings/data', alice, { w: aliceId, do: 'setting', dataset: 'menu', rights: 'read', days: '7' });
        const bob = magnetic.owners.of(bobId);

        // Act
        await grants.recordCreated(aliceId, 'menu', 'coffee', bob);
        await grants.recordCreated(aliceId, 'menu', 'coffee', bob);
        await grants.recordCreated(aliceId, 'menu', 'scone', magnetic.owners.of(aliceId));
        const access = await grants.boundAccess(bobId, aliceId, 'menu');

        // Assert
        const patterns = (access.grants ?? []).map((token) => readGrant(token)?.pattern);
        expect(patterns.filter((pattern) => pattern === '$.data.menu.data.records.coffee')).toHaveLength(1);
        expect(patterns).not.toContain('$.data.menu.data.records.scone');
        expect(readGrant(access.grants?.[0] as string)?.rights).toEqual(['read']);
    }, 30_000);
    it('should let Bob add notes stamped with his party and the time, and change only his own, while people may add to the dataset', async () => {
        // Arrange
        const tools = magnetic.toolsOf(await magnetic.workspaces.get(aliceId));
        await tool(tools, 'ui_model_write', {
            model: 'note',
            operations: [
                { op: 'set', field: 'text', type: 'string', required: true },
                { op: 'set', field: 'author', type: 'string', stamp: 'actor' },
                { op: 'set', field: 'sent', type: 'dateTime', stamp: 'now' }
            ]
        });
        await tool(tools, 'ui_data_write', { dataset: 'notes', model: 'note', operations: [{ op: 'set', path: 'first', value: { text: 'Hi' } }] });
        await page('/settings/data', alice, { w: aliceId, do: 'setting', dataset: 'notes', rights: 'add', days: '7' });
        const party = await grants.memberParty(aliceId, bobId);

        // Act
        const adding = await bobChanges(
            [
                { path: '$.data.records.hello', op: 'set', value: { text: 'Hello', author: 'someone else' } },
                { path: '$.data.records.hello', op: 'set', value: { text: 'Hello' } },
                { path: '$.data.records.first.text', op: 'set', value: 'Changed' }
            ],
            'notes'
        );
        await vi.waitFor(async () => {
            const patterns = ((await grants.boundAccess(bobId, aliceId, 'notes')).grants ?? []).map((token) => readGrant(token)?.pattern);
            expect(patterns).toContain('$.data.notes.data.records.hello');
        });
        const changing = await bobChanges(
            [
                { path: '$.data.records.hello.text', op: 'set', value: 'Hello again' },
                { path: '$.data.records.hello.author', op: 'set', value: 'someone else' }
            ],
            'notes'
        );

        // Assert
        expect(adding).toEqual(['rejected', 'adjusted', 'rejected']);
        expect(changing).toEqual(['applied', 'rejected']);
        const hello = (await magnetic.namespaceAt(address('notes')))?.get('$.data.records.hello') as Record<string, unknown>;
        expect(hello).toMatchObject({ text: 'Hello again', author: party });
        expect(typeof hello['sent']).toBe('string');
        expect(party).toMatch(/^[0-9a-f-]{36}$/);
    }, 30_000);

    it('should stamp the records a merge adds without dropping the others, and refuse a write of the part store that changes a stamp', async () => {
        // Arrange
        const tools = magnetic.toolsOf(await magnetic.workspaces.get(aliceId));
        await tool(tools, 'ui_model_write', {
            model: 'memo',
            operations: [
                { op: 'set', field: 'text', type: 'string', required: true },
                { op: 'set', field: 'author', type: 'string', stamp: 'actor' },
                { op: 'set', field: 'sent', type: 'dateTime', stamp: 'now' }
            ]
        });
        await tool(tools, 'ui_data_write', { dataset: 'memos', model: 'memo', operations: [{ op: 'set', path: 'first', value: { text: 'Hi' } }] });
        await page('/settings/data', alice, { w: aliceId, do: 'setting', dataset: 'memos', rights: 'add', days: '7' });
        const party = await grants.memberParty(aliceId, bobId);
        const authority = await magnetic.namespaceAt(address('memos'));
        const first = authority?.get('$.data.records.first') as Record<string, unknown>;

        // Act
        const merged = await bobChanges([{ path: '$.data.records', op: 'merge', value: { hey: { text: 'Hey' } } }], 'memos');
        const rewrite = await tools.find((candidate) => candidate.name === 'ui_data_write')?.run({ dataset: 'memos', operations: [{ op: 'set', path: 'hey.author', value: 'someone else' }] } as never);

        // Assert
        expect(merged).toEqual(['adjusted']);
        expect(typeof first['sent']).toBe('string');
        expect(authority?.get('$.data.records.first')).toEqual(first);
        expect(authority?.get('$.data.records.hey')).toMatchObject({ text: 'Hey', author: party });
        expect(rewrite?.isError).toBe(true);
        expect(authority?.get('$.data.records.hey.author')).toBe(party);
    }, 30_000);

    it("should admit nobody to a family's members by a readers dataset people may write, and Bob by his party otherwise", async () => {
        // Arrange
        const tools = magnetic.toolsOf(await magnetic.workspaces.get(aliceId));
        await tool(tools, 'ui_data_write', { dataset: 'rooms', model: 'item', operations: [{ op: 'set', path: 'ra', value: { name: 'Ours' } }] });
        const access = grants.datasetAccessFor(aliceId);
        const party = await grants.memberParty(aliceId, bobId);

        // Act
        await page('/settings/data', alice, { w: aliceId, do: 'setting', dataset: 'rooms', rights: 'write', days: '7' });
        const writable = await access.familyReader(bobId, 'rooms');
        await page('/settings/data', alice, { w: aliceId, do: 'setting', dataset: 'rooms', rights: 'read', days: '7' });
        const readable = await access.familyReader(bobId, 'rooms');

        // Assert
        expect(writable).toBeUndefined();
        expect(readable).toEqual({ party });
    }, 30_000);
});
