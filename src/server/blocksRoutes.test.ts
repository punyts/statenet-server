import type { PreviewBrowser, UiToolDefinition } from '@punyts/statenet/stateui';
import type { TestDatabase } from '@punyts/statenet-pg/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { edgeTestDatabase } from '../testing/testDb.js';
import { startPgEdge } from '../backend.js';
import type { RunningPgEdge } from '../backend.js';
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

type Answer = { status: number; body: Record<string, any> };

// The editor's Blocks modal over a server with the library installed (docs/design/magnetic-editor-blocks.md)
describe("The editor's blocks routes", () => {
    let database: TestDatabase;
    let magnetic: RunningPgEdge;
    let alice: string;
    let appId: string;

    const get = async (what: string): Promise<Answer> => {
        const response = await fetch(`${magnetic.origin}/edit/${appId}/views/${what}`, { headers: { Cookie: alice } });
        return { status: response.status, body: (await response.json()) as Record<string, any> };
    };
    const post = async (body: Record<string, unknown>): Promise<Answer> => {
        const response = await fetch(`${magnetic.origin}/edit/${appId}/views/blocks`, {
            method: 'POST',
            headers: { Cookie: alice, Origin: magnetic.origin, 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        return { status: response.status, body: (await response.json()) as Record<string, any> };
    };

    beforeAll(async () => {
        database = await edgeTestDatabase();
        magnetic = await startPgEdge({ systemSeed: TEST_SYSTEM_SEED, database: database.db, host: '127.0.0.1', port: 0, report: { info: () => undefined }, devUsers: ['alice'], starter: 'showcase', browser: noBrowser, secretKey: 'a-test-secret-key-of-length' });
        const signedIn = await fetch(`${magnetic.origin}/signin/dev`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ user: 'alice' }).toString(), redirect: 'manual' });
        alice = (signedIn.headers.get('set-cookie') ?? '').split(';')[0] as string;
        const aliceId = (await magnetic.sessions.find(alice.split('=')[1]))?.userId as string;
        const tools = magnetic.toolsOf(await magnetic.workspaces.get(aliceId));
        appId = (await tool(tools, 'ui_app_create', { name: 'books', home: { component: 'panel', children: {} } }))['id'] as string;
    }, 1_200_000);

    afterAll(async () => {
        await magnetic.stop();
        await database.drop();
    });

    it("should list the library's blocks of each layer with a card's words and an icon whose path data comes with them", async () => {
        // Act
        const screens = await get('blocks?layer=screens');
        const themes = await get('blocks?layer=themes');
        const data = await get('blocks?layer=data');
        const logic = await get('blocks?layer=logic');
        const apps = await get('blocks?layer=apps');

        // Assert
        const screen = (screens.body['blocks'] as Record<string, unknown>[])[0];
        expect(screen).toMatchObject({ icon: 'layout-dashboard', group: expect.any(String), title: expect.any(String) });
        expect(String(screen?.['from'])).toMatch(/^library\..+@\d+\.\d+\.\d+$/);
        expect(Object.keys(screens.body['icons'] as object)).toEqual(['layout-dashboard']);
        expect((themes.body['blocks'] as { name: string }[]).map((block) => block.name)).toContain('nightOwl');
        expect((data.body['blocks'] as { name: string; title: string }[]).find((block) => block.name === 'business.accounting.sampleCashEntries')?.title).toBe('Cash entries');
        expect((logic.body['blocks'] as unknown[]).length).toBeGreaterThan(0);
        expect(apps.status).toBe(400);
    });

    it("should make a theme preset the app's default theme and bind a library dataset once, by the name the library's screens read, with the columns a table takes from it", async () => {
        // Arrange
        // The app's revision, as the page holds it from the app's source
        const start = ((await (await fetch(`${magnetic.origin}/edit/${appId}/source`, { headers: { Cookie: alice } })).json()) as { revision: number }).revision;

        // Act
        const themed = await post({ layer: 'themes', name: 'nightOwl', revision: start });
        const stale = await post({ layer: 'themes', name: 'nightOwl', revision: start });
        const bound = await post({ layer: 'data', name: 'business.accounting.sampleCashEntries', revision: themed.body['appRevision'] });
        // Dropped again on a table without columns: the answer holds the columns the table takes from the model's fields
        const again = await post({ layer: 'data', name: 'business.accounting.sampleCashEntries', component: 'table', revision: bound.body['appRevision'] });
        const asked = await post({ layer: 'screens', name: 'universal.screen.recordTable', revision: again.body['appRevision'] });
        const cash = await get('state?path=$.data.cashEntries');

        // Assert: a preset is made the owner's theme under a theme name and is the app's default
        expect(themed.status, JSON.stringify(themed.body)).toBe(200);
        expect(themed.body['theme']).toBe('night-owl');
        expect(((await get('theme')).body['appThemes'] as string[])[0]).toBe('night-owl');
        expect(stale.status).toBe(409);
        // A library dataset is copied with its records and bound once; a screen is asked of the agent, not made here
        expect(bound.status, JSON.stringify(bound.body)).toBe(200);
        expect(bound.body['path']).toBe('$.data.cashEntries');
        expect(again.body['path']).toBe('$.data.cashEntries');
        expect(bound.body['fill']).toEqual({});
        const columns = Object.values((again.body['fill'] as { columns: Record<string, { field: string; _title: string }> }).columns);
        expect(columns.length).toBeGreaterThan(1);
        expect(columns.every((column) => typeof column.field === 'string' && column._title !== '')).toBe(true);
        expect(Object.keys(cash.body['value'] as object).length).toBeGreaterThan(0);
        expect(asked.status).toBe(400);
    });
});
