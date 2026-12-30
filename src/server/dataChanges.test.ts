import { testWire } from '../testing/syncWire.js';
import type { PreviewBrowser, UiToolDefinition } from '@punyts/statenet/stateui';
import { PgDataChangeLog } from '@punyts/statenet-pg/edge';
import type { TestDatabase } from '@punyts/statenet-pg/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { StateGrants } from '@punyts/statenet/edge';
import { edgeTestDatabase } from '../testing/testDb.js';
import { startTestEdge } from '../testing/edge.js';
import type { TestEdge } from '../testing/edge.js';
import { TEST_SYSTEM_SEED } from '../testing/product.js';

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

/** A value of a sensitive field that must never reach the log or the report */
const SECRET = 'diagnosis-never-logged-4711';

async function tool(tools: readonly UiToolDefinition[], name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const outcome = await tools.find((candidate) => candidate.name === name)?.run(args as never);
    if (outcome === undefined || outcome.isError) throw new Error(`${name}: ${JSON.stringify(outcome?.body)}`);
    return outcome.body as Record<string, unknown>;
}

describe('The change log of a dataset (docs/design/stateui-hard-ip-gaps.md, G8)', () => {
    let database: TestDatabase;
    let magnetic: TestEdge;
    let grants: StateGrants;
    let log: PgDataChangeLog;
    let alice: string;
    let aliceId: string;
    let bobId: string;
    const reported: string[] = [];

    const signIn = async (user: string): Promise<string> => {
        const response = await fetch(`${magnetic.origin}/signin/dev`, { method: 'POST', redirect: 'manual', headers: { Origin: magnetic.origin, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ user }).toString() });
        return (response.headers.get('set-cookie') ?? '').split(';')[0] as string;
    };
    const idOf = async (cookie: string): Promise<string> => (await magnetic.sessions.find(cookie.split('=')[1]))?.userId as string;
    /** A change as the Data page's request effect sends it: where it leads, or why not */
    const post = async (form: Record<string, string>): Promise<{ next?: string; message?: string }> => {
        const response = await fetch(`${magnetic.origin}/settings/data`, {
            method: 'POST',
            redirect: 'manual',
            headers: { Cookie: alice, Origin: magnetic.origin, Accept: 'application/json', 'Content-Type': 'application/json' },
            body: JSON.stringify(form)
        });
        return (await response.json()) as { next?: string; message?: string };
    };
    let runs = 0;
    const address = (dataset: string): string => `${magnetic.owners.of(aliceId)}/data/${dataset}`;

    /** Bob's changes through his bound access (or his agent's), as his binding would send them: the result of each */
    const bobChanges = async (dataset: string, changes: ReadonlyArray<{ path: string; op: 'set' | 'delete'; value?: unknown }>, agent?: string): Promise<Array<string | undefined>> => {
        const bound = await grants.boundAccess(bobId, aliceId, dataset);
        const access = agent === undefined ? bound : { ...bound, agent };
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
        const report = (message: string, fields?: unknown): void => {
            reported.push(`${message} ${JSON.stringify(fields ?? {})}`);
        };
        magnetic = await startTestEdge({ systemSeed: TEST_SYSTEM_SEED, database: database.db, host: '127.0.0.1', port: 0, report: { info: report }, devUsers: ['alice', 'bob'], starter: 'none', browser: noClient, secretKey: 'a test secret key of some length' });
        grants = magnetic.stateGrants as StateGrants;
        log = new PgDataChangeLog(database.db);
        alice = await signIn('alice');
        aliceId = await idOf(alice);
        bobId = await idOf(await signIn('bob'));
        const tools = magnetic.toolsOf(await magnetic.workspaces.get(aliceId));
        await tool(tools, 'ui_model_write', {
            model: 'patient',
            operations: [
                { op: 'set', field: 'name', type: 'string', required: true },
                { op: 'set', field: 'diagnosis', type: 'string', sensitive: true }
            ]
        });
        await tool(tools, 'ui_data_write', { dataset: 'patients', model: 'patient', audit: true, operations: [{ op: 'set', path: 'ann', value: { name: 'Ann' } }] });
        await tool(tools, 'ui_data_write', { dataset: 'quiet', model: 'patient', operations: [{ op: 'set', path: 'cy', value: { name: 'Cy' } }] });
    }, 60_000);

    afterAll(async () => {
        await magnetic.stop();
        await database.drop();
    });

    it("should log who added, changed and deleted which record and field, never a sensitive field's value", async () => {
        // Arrange
        const tools = magnetic.toolsOf(await magnetic.workspaces.get(aliceId));
        const party = await grants.memberParty(aliceId, bobId);

        // Act
        const results = await bobChanges('patients', [
            { path: '$.data.records.ben', op: 'set', value: { name: 'Ben' } },
            { path: '$.data.records.ann.name', op: 'set', value: 'Ann Lee' }
        ]);
        // a sensitive value is refused in a dataset's records, so it never reaches the authority, the log or the report
        const sensitive = await tools.find((candidate) => candidate.name === 'ui_data_write')?.run({ dataset: 'patients', operations: [{ op: 'set', path: 'ann.diagnosis', value: SECRET }] } as never);
        await tool(tools, 'ui_data_write', { dataset: 'patients', operations: [{ op: 'set', path: 'ann.name', value: 'Ann Owner' }] });
        const deleted = await bobChanges('patients', [{ path: '$.data.records.ben', op: 'delete' }]);
        await vi.waitFor(async () => expect(await log.read(aliceId, { dataset: 'patients', limit: 10 })).toHaveLength(5));
        const entries = await log.read(aliceId, { dataset: 'patients', limit: 10 });

        // Assert
        expect(sensitive?.isError).toBe(true);
        expect(results).toEqual(['applied', 'applied']);
        expect(deleted).toEqual(['applied']);
        expect(entries.map((entry) => [entry.key, entry.field, entry.kind])).toEqual([
            ['ben', undefined, 'deleted'],
            ['ann', 'name', 'changed'],
            ['ann', 'name', 'changed'],
            ['ben', undefined, 'added'],
            // the dataset was made with its log on
            ['', undefined, 'started']
        ]);
        expect(entries.filter((entry) => entry.party === party).map((entry) => entry.kind)).toEqual(['deleted', 'changed', 'added']);
        expect(entries[0]?.actor).toBe(magnetic.owners.of(bobId));
        expect(JSON.stringify(entries)).not.toContain(SECRET);
        expect(JSON.stringify(entries)).not.toContain('Ann Lee');
        expect(JSON.stringify(entries)).not.toContain('Ann Owner');
        expect(reported.join('\n')).not.toContain(SECRET);
        expect((await log.read(aliceId, { dataset: 'patients', key: 'ann', limit: 10 })).map((entry) => entry.field)).toEqual(['name', 'name']);
    }, 30_000);

    it('should log nothing for a dataset that does not turn it on', async () => {
        // Act
        const results = await bobChanges('quiet', [{ path: '$.data.records.cy.name', op: 'set', value: 'Cy Ng' }]);

        // Assert
        expect(results).toEqual(['applied']);
        expect(await log.read(aliceId, { dataset: 'quiet', limit: 10 })).toEqual([]);
    }, 30_000);

    it("should log an agent's change as the person's it acts for", async () => {
        // Arrange
        const party = await grants.memberParty(aliceId, bobId);

        // Act
        const results = await bobChanges('patients', [{ path: '$.data.records.ann.name', op: 'set', value: 'Ann Agent' }], 'agent-of-bob');
        await vi.waitFor(async () => expect(await log.read(aliceId, { dataset: 'patients', key: 'ann', limit: 10 })).toHaveLength(3));
        const [latest] = await log.read(aliceId, { dataset: 'patients', key: 'ann', limit: 1 });

        // Assert
        expect(results).toEqual(['applied']);
        expect(latest).toMatchObject({ field: 'name', kind: 'changed', actor: magnetic.owners.of(bobId), party });
    }, 30_000);

    it("should turn a dataset's log off, saying so, and set the workspace's retention on the Data page", async () => {
        // Act
        const answer = await post({ w: aliceId, do: 'setting', dataset: 'patients', rights: 'write', days: '7', audit: 'false', retention: '30' });
        await bobChanges('patients', [{ path: '$.data.records.ann.name', op: 'set', value: 'Ann Ng' }]);
        const refused = await post({ w: aliceId, do: 'setting', dataset: 'patients', rights: 'write', days: '7', retention: '0' });
        const services = await magnetic.workspaces.get(aliceId);

        // Assert
        expect(answer.next).toContain('done=settingSaved');
        expect(refused.message).toBeDefined();
        expect((await services.parts.findByName('data', 'patients'))?.body.audit).toBeUndefined();
        expect(await log.retention(aliceId)).toBe(30);
        expect(await log.read(aliceId, { dataset: 'patients', key: 'ann', limit: 10 })).toHaveLength(3);
        await vi.waitFor(async () => expect((await log.read(aliceId, { dataset: 'patients', key: '', limit: 10 })).map((entry) => entry.kind)).toEqual(['stopped', 'started']));
    }, 30_000);

    it('should save a setting whose log and retention the page leaves empty, keeping them as they were', async () => {
        // Arrange
        const before = await log.retention(aliceId);

        // Act
        const answer = await post({ w: aliceId, do: 'setting', dataset: 'patients', rights: 'request', days: '7', audit: '', retention: '' });

        // Assert
        expect(answer.next).toContain('done=settingSaved');
        expect(await log.retention(aliceId)).toBe(before);
    }, 30_000);
});
