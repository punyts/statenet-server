import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PreviewBrowser } from '@punyts/statenet/stateui';
import { migrate, STATENET_PG_MIGRATIONS } from '@punyts/statenet-pg';
import { createTestDatabase } from '@punyts/statenet-pg/testing';
import type { TestDatabase } from '@punyts/statenet-pg/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startPgEdge } from '../backend.js';
import type { RunningPgEdge } from '../backend.js';
import { TEST_SYSTEM_SEED } from '../testing/product.js';
import { ALL_MIGRATIONS } from './db.js';
import { ensureSystemOwners } from './systemOwners.js';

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

const ANA = '11111111-1111-4111-8111-111111111111';
const ORG = '22222222-2222-4222-8222-222222222222';
const WORKSPACE = '33333333-3333-4333-8333-333333333333';
const GROUP = '44444444-4444-4444-8444-444444444444';
const FEEDBACK = '55555555-5555-4555-8555-555555555555';

/** A migration set of one file, in a folder of its own */
function setOf(owner: string, file: string, dirs: string[]): { owner: string; dir: string } {
    const dir = mkdtempSync(join(tmpdir(), 'carry-'));
    dirs.push(dir);
    copyFileSync(file, join(dir, '0001_baseline.sql'));
    return { owner, dir };
}

describe('the carry-over of the edge tables', () => {
    let test: TestDatabase;
    let edge: RunningPgEdge;
    const dirs: string[] = [];
    /** What the server reported while it started */
    const reported: { message: string; fields: Record<string, unknown> }[] = [];

    beforeAll(async () => {
        // Arrange: a database as the hosted one is, with the edge's old tables and their rows
        test = await createTestDatabase([
            setOf('statenet-pg', join(STATENET_PG_MIGRATIONS.dir, '0001_state.sql'), dirs),
            setOf('statenet-pg-edge', fileURLToPath(new URL('./fixtures/0001_edge.sql', import.meta.url)), dirs)
        ]);
        await test.db.query("INSERT INTO app_user (id, name, email, email_verified, owner_number) VALUES ($1, 'Ana', 'ana@example.com', true, 1000000001)", [ANA]);
        await test.db.query("INSERT INTO identity (provider, subject, user_id) VALUES ('linkedin', 'ana-sub', $1)", [ANA]);
        await test.db.query("INSERT INTO org (id, slug, name, created_by, owner_number) VALUES ($1, 'geek', 'Geek', $2, 1000000000)", [ORG, ANA]);
        await test.db.query("INSERT INTO workspace (id, kind, org_id) VALUES ($1, 'org', $2)", [WORKSPACE, ORG]);
        await test.db.query("INSERT INTO org_member (org_id, user_id, role) VALUES ($1, $2, 'owner')", [ORG, ANA]);
        await test.db.query("INSERT INTO org_group (id, org_id, name) VALUES ($1, $2, 'Family')", [GROUP, ORG]);
        await test.db.query('INSERT INTO org_group_member (group_id, user_id) VALUES ($1, $2)', [GROUP, ANA]);
        await test.db.query("INSERT INTO feedback (id, user_id, kind, text) VALUES ($1, $2, 'feature', 'More colour')", [FEEDBACK, ANA]);
        await test.db.query("INSERT INTO agent_credit (id, user_id, kind, dollars, provider, provider_ref) VALUES (gen_random_uuid(), $1, 'gift', 5, 'admin', 'gift-1')", [ANA]);
        await test.db.query("INSERT INTO workspace_stamp (workspace_id, name, value) VALUES ($1, 'starter', '{\"v\":1}')", [WORKSPACE]);
        // an audit event of an org deleted since, which no owner holds any more
        await test.db.query("INSERT INTO audit_event (org_id, action) VALUES ('66666666-6666-4666-8666-666666666666', 'org.deleted')");
        // the migrations of now, then the server's start, which carries the rows over
        await migrate(test.db, ALL_MIGRATIONS);
        await ensureSystemOwners(test.db);
        edge = await startPgEdge({ systemSeed: TEST_SYSTEM_SEED, database: test.db, host: '127.0.0.1', port: 0, report: { info: (message, fields) => void reported.push({ message, fields }) }, starter: 'none', browser: noBrowser });
    }, 120_000);

    afterAll(async () => {
        await edge?.stop();
        await test?.drop();
        for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
    });

    it('should keep the person, their identity and their owner number', async () => {
        // Act
        const user = await edge.stores.accounts.byVerifiedEmail('ana@example.com');
        const again = await edge.stores.accounts.signIn({ provider: 'linkedin', subject: 'ana-sub' }, { name: 'Ana' });
        const number = (await test.db.query<{ number: string }>('SELECT number::text FROM statenet_owner WHERE id = $1', [ANA])).rows[0]?.number;

        // Assert
        expect(user?.id).toBe(ANA);
        expect(again.id).toBe(ANA);
        expect(number).toBe('1000000001');
    });

    it('should keep the org, its workspace, members and groups', async () => {
        // Act
        const org = await edge.stores.orgs.bySlug('geek');
        const memberships = await edge.stores.orgs.of(ANA);
        const groups = await edge.stores.orgs.groups(ANA, ORG);

        // Assert
        expect(org).toMatchObject({ id: ORG, workspaceId: WORKSPACE, name: 'Geek' });
        expect(memberships.map((membership) => [membership.id, membership.role])).toEqual([[ORG, 'owner']]);
        expect(groups.map((group) => [group.id, group.name])).toEqual([[GROUP, 'Family']]);
    });

    it('should keep feedback, credits and stamps', async () => {
        // Act
        const feedback = await edge.stores.feedback.latest(10);
        const credits = await edge.stores.credits.of(ANA);
        const stamp = await edge.stores.stamps.get(WORKSPACE, 'starter');

        // Assert
        expect(feedback.map((entry) => [entry.id, entry.text])).toEqual([[FEEDBACK, 'More colour']]);
        expect(credits.map((credit) => credit.dollars)).toEqual([5]);
        expect(stamp).toEqual({ v: 1 });
    });

    it("should tell the server's reporter how many owners it wrote and how many rows it left", () => {
        // Act
        const line = reported.find((entry) => entry.message === 'Edge tables carried over');

        // Assert
        // the deleted org's audit event is the row left behind
        expect(line?.fields).toMatchObject({ skipped: 1 });
        expect(line?.fields['owners']).toBeGreaterThan(0);
    });
});
