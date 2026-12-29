import { memoryObjectStore } from '@punyts/state-sync/authority';
import { RESERVED_OWNERS, SEED_OWNERS } from '@punyts/statenet';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TestDatabase } from '@punyts/statenet-pg/testing';
import { DEMO_WORKSPACE_ID, ICONS_WORKSPACE_ID, IMAGES_WORKSPACE_ID, LIBRARY_WORKSPACE_ID, PAGES_WORKSPACE_ID, SHOWCASE_WORKSPACE_ID, SYSTEM_OWNERS, SYSTEM_USER_ID, THEMES_WORKSPACE_ID, UNIVERSAL_WORKSPACE_ID } from '@punyts/statenet/edge';
import { pgEdgeBackend } from '../backend.js';
import { NO_BROWSER, startTestEdge } from '../testing/edge.js';
import type { TestEdge } from '../testing/edge.js';
import { TEST_SYSTEM_SEED } from '../testing/product.js';
import { edgeTestDatabase } from '../testing/testDb.js';

let test: TestDatabase;
let edge: TestEdge | undefined;

beforeEach(async () => {
    test = await edgeTestDatabase();
});

afterEach(async () => {
    await edge?.stop();
    edge = undefined;
    await test.drop();
});

/** A started edge over the test's database, whose stores register people and orgs as owners */
const started = async (): Promise<TestEdge> => {
    edge = await startTestEdge({ systemSeed: TEST_SYSTEM_SEED, database: test.db, host: '127.0.0.1', port: 0, report: { info: () => undefined }, starter: 'none', browser: NO_BROWSER });
    return edge;
};

const numberOf = async (id: string): Promise<number> => Number((await test.db.query<{ number: string }>('SELECT number FROM statenet_owner WHERE id = $1', [id])).rows[0]?.number);

describe('owner numbers', () => {
    it('should give each person and each org the next number of one sequence, and list every owner with the workspace that is its tree', async () => {
        // Arrange
        const { accounts, orgs } = (await started()).stores;
        const ana = await accounts.signIn({ provider: 'dev', subject: 'ana' }, { name: 'Ana' });

        // Act
        const made = await orgs.create(ana.id, { name: 'Acme', slug: 'acme' });
        const ben = await accounts.signIn({ provider: 'dev', subject: 'ben' }, { name: 'Ben' });

        // Assert
        const [org, workspace] = [made.id, made.workspaceId];
        const first = await numberOf(ana.id);
        expect([await numberOf(org), await numberOf(ben.id)]).toEqual([first + 1, first + 2]);
        const owners = (await test.db.query<{ number: string; kind: string; id: string; workspace_id: string }>('SELECT number, kind, id, workspace_id FROM statenet_owner WHERE id = ANY($1::uuid[]) ORDER BY number', [[ana.id, org, ben.id]])).rows;
        expect(owners.map((owner) => [Number(owner.number), owner.kind, owner.id, owner.workspace_id])).toEqual([
            [first, 'user', ana.id, ana.id],
            [first + 1, 'org', org, workspace],
            [first + 2, 'user', ben.id, ben.id]
        ]);
    });

    it('should give the first person a number from the reserved line up, and keep the system, seed and pages owners below it', async () => {
        // Arrange
        const { accounts } = (await started()).stores;

        // Act
        const ana = await accounts.signIn({ provider: 'dev', subject: 'ana' }, { name: 'Ana' });

        // Assert
        expect(await numberOf(ana.id)).toBeGreaterThanOrEqual(1_000_000_000);
        expect(Number(RESERVED_OWNERS)).toBe(1_000_000_000);
        const fixed = (await test.db.query<{ number: string; id: string }>("SELECT number, id FROM statenet_owner WHERE kind = 'system' ORDER BY number")).rows;
        expect(fixed.map((owner) => [Number(owner.number), owner.id])).toEqual([
            [1, SYSTEM_USER_ID],
            [Number(SEED_OWNERS.demo), DEMO_WORKSPACE_ID],
            [Number(SEED_OWNERS.showcase), SHOWCASE_WORKSPACE_ID],
            [Number(SEED_OWNERS.library), LIBRARY_WORKSPACE_ID],
            [Number(SEED_OWNERS.themes), THEMES_WORKSPACE_ID],
            [Number(SEED_OWNERS.universal), UNIVERSAL_WORKSPACE_ID],
            [Number(SEED_OWNERS.icons), ICONS_WORKSPACE_ID],
            [Number(SEED_OWNERS.images), IMAGES_WORKSPACE_ID],
            [100, PAGES_WORKSPACE_ID]
        ]);
    });
    it("should make a seed owner a database lacks known at start, leaving the owners it has as they are", async () => {
        // Arrange: a database migrated before the universal org, whose library row was renamed
        await test.db.query('DELETE FROM statenet_owner WHERE id = $1', [UNIVERSAL_WORKSPACE_ID]);
        await test.db.query("UPDATE statenet_owner SET name = 'Patterns' WHERE id = $1", [LIBRARY_WORKSPACE_ID]);

        // Act
        await pgEdgeBackend(test.db, { record: memoryObjectStore() }).assertReady();

        // Assert
        const rows = (await test.db.query<{ id: string; name: string; number: string }>('SELECT id, name, number FROM statenet_owner WHERE id = ANY($1::uuid[]) ORDER BY number', [[LIBRARY_WORKSPACE_ID, UNIVERSAL_WORKSPACE_ID]])).rows;
        expect(rows.map((row) => [row.id, row.name, Number(row.number)])).toEqual([
            [LIBRARY_WORKSPACE_ID, 'Patterns', Number(SEED_OWNERS.library)],
            [UNIVERSAL_WORKSPACE_ID, 'Universal', Number(SEED_OWNERS.universal)]
        ]);
        expect((await test.db.query("SELECT 1 FROM statenet_owner WHERE kind = 'system'")).rowCount).toBe(SYSTEM_OWNERS.length);
    });
});
