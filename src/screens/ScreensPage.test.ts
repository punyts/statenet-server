import type { PreviewBrowser } from '@punyts/statenet/stateui';
import type { TestDatabase } from '@punyts/statenet-pg/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { edgeTestDatabase } from '../testing/testDb.js';
import { SCREENS_KEYS } from '@punyts/statenet/edge';

interface Logic {
    computes: Record<string, { run: string }>;
    rules: Record<string, { do?: unknown }>;
}
import { startPgEdge } from '../backend.js';
import type { RunningPgEdge } from '../backend.js';
import { TEST_SYSTEM_SEED } from '../testing/product.js';

const silent = { info: () => undefined, warn: () => undefined, error: () => undefined, debug: () => undefined } as never;
const noBrowser = { open: async () => ({ rendered: false }), rendered: async () => [], screenshot: async () => ({}), interact: async () => ({}), closePage: async () => undefined, close: async () => undefined } as unknown as PreviewBrowser;

interface Node {
    component: string;
    children?: Record<string, Node>;
    content?: Node;
    card?: Node;
    on?: Record<string, unknown>;
}

describe('The screens board page', () => {
    let magnetic: RunningPgEdge;
    let test: TestDatabase;
    let alice: string;

    beforeAll(async () => {
        test = await edgeTestDatabase();
        magnetic = await startPgEdge({ systemSeed: TEST_SYSTEM_SEED, database: test.db, host: '127.0.0.1', port: 0, report: silent, devUsers: ['alice'], starter: 'none', browser: noBrowser });
        const response = await fetch(`${magnetic.origin}/signin/dev`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ user: 'alice' }).toString(), redirect: 'manual' });
        alice = (response.headers.get('set-cookie') ?? '').split(';')[0] as string;
    }, 60_000);

    afterAll(async () => {
        await magnetic.stop();
        await test.drop();
    });

    it('should serve a signed-in person the canvas around the board of screens, in every language, its nodes linked to the board data and its own logic folding what they raise', async () => {
        // Act
        const anonymous = await fetch(`${magnetic.origin}/assets/screens.json`);
        const served = await fetch(`${magnetic.origin}/assets/screens.json`, { headers: { Cookie: alice } });
        const body = (await served.json()) as { document: { screens: { home: { root: Node; locales?: Record<string, unknown> } }; data: Record<string, unknown>; logic: Logic } };

        // Assert
        expect(anonymous.status).toBe(401);
        expect(served.status).toBe(200);
        const home = body.document.screens.home;
        expect(Object.keys(home.locales ?? {}).sort()).toEqual(['de', 'es', 'fr']);
        const canvas = home.root.children?.[SCREENS_KEYS.canvas] as Node;
        // The page holds no data (6s): the canvas holds its own settings, and its logic follows the view the editor binds
        expect(canvas).toMatchObject({ component: 'viewport', '@id': 'canvas', hand: false });
        expect(canvas).not.toHaveProperty(['<-x']);
        expect(body.document.data ?? {}).toEqual({});
        expect(body.document.logic.rules['shown_canvas_x']?.do).toEqual([{ command: 'set', target: '#canvas.x', value: '{{ $.work.screens.view.x }}' }]);
        expect(body.document.logic.rules['heard_canvas_x']?.do).toEqual([{ command: 'set', target: '$.work.screens.view.x', value: '{{ #canvas.x }}' }]);
        expect(body.document.logic.computes['boardStep']?.run).toBe('$.components.embeddedApp.functions.boardStep');
        expect(body.document.logic.computes['boardShown']?.run).toBe('$.components.embeddedApp.functions.boardShown');
        const board = canvas.content as Node;
        expect(board).toMatchObject({ component: 'board', key: 'id', columnField: 'column', orderField: 'row', bare: true, records: [], movable: false });
        expect(board).toMatchObject({ '@id': 'board' });
        const card = (board.card as Node).children?.['tile'] as Node;
        expect(card.children?.['app']).toMatchObject({ component: 'embeddedApp', '<-live': '$row.live', '<-active': '$row.active', '<-appScreen': '$row.id' });
        expect(card.children?.['app']).toMatchObject({ '@id': 'app' });
        expect(card.children?.['app']?.on).toMatchObject({ press: expect.anything(), menu: expect.anything(), navigated: expect.anything() });
    }, 60_000);
});
