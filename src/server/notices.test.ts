import { PgNoticeStore } from '@punyts/statenet-pg/edge';
import type { TestDatabase } from '@punyts/statenet-pg/testing';
import { edgeCrypto } from '@punyts/statenet/edge';
import { generateVapidKeys } from '@punyts/stateui-app/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { edgeTestDatabase } from '../testing/testDb.js';
import { startTestEdge } from '../testing/edge.js';
import type { TestEdge } from '../testing/edge.js';
import { TEST_SYSTEM_SEED } from '../testing/product.js';

describe('Notices (docs/design/stateui-hard-ip-gaps.md, G5)', () => {
    let database: TestDatabase;
    let magnetic: TestEdge;
    let store: PgNoticeStore;
    let alice: string;
    let aliceId: string;

    const signIn = async (user: string): Promise<string> => {
        const response = await fetch(`${magnetic.origin}/signin/dev`, { method: 'POST', redirect: 'manual', headers: { Origin: magnetic.origin, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ user }).toString() });
        return (response.headers.get('set-cookie') ?? '').split(';')[0] as string;
    };
    const send = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}): Promise<Response> =>
        fetch(`${magnetic.origin}${path}`, {
            method: init.method ?? 'GET',
            redirect: 'manual',
            headers: { Origin: magnetic.origin, Accept: 'application/json', ...(init.cookie !== undefined && { Cookie: init.cookie }), ...(init.body !== undefined && { 'Content-Type': 'application/json' }) },
            ...(init.body !== undefined && { body: JSON.stringify(init.body) })
        });

    beforeAll(async () => {
        database = await edgeTestDatabase();
        magnetic = await startTestEdge({
            systemSeed: TEST_SYSTEM_SEED, database: database.db, host: '127.0.0.1', port: 0, report: { info: () => undefined }, devUsers: ['alice', 'bob'], starter: 'none',
            secretKey: 'a test secret key of some length',
            vapid: { ...(await generateVapidKeys(edgeCrypto())), subject: 'mailto:ops@example.test' }
        });
        store = new PgNoticeStore(database.db);
        alice = await signIn('alice');
        aliceId = (await magnetic.sessions.find(alice.split('=')[1]))?.userId as string;
    }, 60_000);

    afterAll(async () => {
        await magnetic.stop();
        await database.drop();
    });

    it('should list a person\'s notices with the unread count, badges and push key, and only to them', async () => {
        // Arrange
        await store.add([{ userId: aliceId, workspaceId: aliceId, appId: 'chat', title: 'New message', body: 'From Bob' }]);
        await store.setBadge(aliceId, aliceId, 'chat', 2);
        const bob = await signIn('bob');

        // Act
        const mine = (await (await send('/notices', { cookie: alice })).json()) as { notices: Array<{ title: string; href: string }>; unread: number; badges: unknown[]; push?: { key: string; worker: string } };
        const bobs = (await (await send('/notices', { cookie: bob })).json()) as { notices: unknown[] };
        const anonymous = await send('/notices');

        // Assert
        expect(mine.notices.map((notice) => notice.title)).toEqual(['New message']);
        expect(mine.unread).toBe(1);
        expect(mine.badges).toEqual([{ workspaceId: aliceId, appId: 'chat', count: 2 }]);
        expect(mine.push?.worker).toBe('/notices-worker.js');
        expect(bobs.notices).toEqual([]);
        expect(anonymous.status).toBe(401);
    });

    it('should open a notice on its screen, marking it read, and mark the rest read on request', async () => {
        // Arrange
        const [opened, other] = await store.add([
            { userId: aliceId, workspaceId: aliceId, appId: 'chat', title: 'Reply', screen: 'thread' },
            { userId: aliceId, workspaceId: aliceId, appId: 'chat', title: 'Other' }
        ]);

        // Act
        const page = await send(`/notices/${opened?.id}`, { method: 'POST', cookie: alice });
        const missing = await send('/notices/no-such-notice', { method: 'POST', cookie: alice });
        const read = (await (await send('/notices/read', { method: 'POST', cookie: alice, body: {} })).json()) as { unread: number };

        // Assert
        expect(await page.json()).toEqual({ next: '/apps/chat/screens/thread' });
        expect(missing.status).toBe(404);
        expect((await store.get(aliceId, other?.id as string))?.read).toBe(true);
        expect(read.unread).toBe(0);
    });

    it('should keep the person\'s delivery preferences and refuse one that is not true or false', async () => {
        // Arrange
        const body = { pushNotices: true, dailyDigest: true };

        // Act
        const saved = await send('/notices/preferences', { method: 'POST', cookie: alice, body });
        const refused = await send('/notices/preferences', { method: 'POST', cookie: alice, body: { emailNotices: 'no' } });

        // Assert
        expect(await saved.json()).toEqual({ preferences: { emailNotices: true, pushNotices: true, dailyDigest: true } });
        expect(refused.status).toBe(400);
        expect(await store.preferences(aliceId)).toEqual({ emailNotices: true, pushNotices: true, dailyDigest: true });
    });

    it('should keep a browser\'s push subscription to a public https endpoint and refuse a private one', async () => {
        // Arrange
        const keys = { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' };

        // Act
        const kept = await send('/notices/push', { method: 'POST', cookie: alice, body: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys } });
        const refused = await send('/notices/push', { method: 'POST', cookie: alice, body: { endpoint: 'https://127.0.0.1/send', keys } });
        const worker = await fetch(`${magnetic.origin}/notices-worker.js`);

        // Assert
        expect(await kept.json()).toEqual({ subscribed: true });
        expect(refused.status).toBe(400);
        expect((await store.subscriptions(aliceId)).map((subscription) => subscription.endpoint)).toEqual(['https://fcm.googleapis.com/fcm/send/abc']);
        expect(worker.headers.get('content-type')).toContain('javascript');
        expect(await worker.text()).toContain('/notices/latest');
    });
});
