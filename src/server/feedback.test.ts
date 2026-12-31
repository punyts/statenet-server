import type { PreviewBrowser } from '@punyts/statenet/stateui';
import type { TestDatabase } from '@punyts/statenet-pg/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { memoryDelivery } from '@punyts/stateui-app/core';
import { FEEDBACK_PER_HOUR, ServerMail, feedbackMessage } from '@punyts/statenet/edge';
import { edgeTestDatabase } from '../testing/testDb.js';
import { editAccount, startTestEdge } from '../testing/edge.js';
import type { TestEdge } from '../testing/edge.js';
import { TEST_SYSTEM_SEED } from '../testing/product.js';

/** No headless browser: these tests never preview */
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

describe("The editor's bug button over HTTP", () => {
    let test: TestDatabase;
    let magnetic: TestEdge;
    let alice: string;
    let bob: string;
    let aliceId: string;
    let appId: string;
    const delivery = memoryDelivery();
    const mailer = new ServerMail({ delivery, from: 'noreply@magnetic.example', service: 'Magnetic' });
    const send = (path: string, cookie: string, method: string, body?: unknown, headers: Record<string, string> = {}): Promise<Response> =>
        fetch(`${magnetic.origin}${path}`, {
            method,
            redirect: 'manual',
            headers: { Cookie: cookie, Origin: magnetic.origin, 'Content-Type': 'application/json', Accept: 'application/json', ...headers },
            ...(body !== undefined && { body: JSON.stringify(body) })
        });
    const signIn = async (user: string): Promise<string> => {
        const response = await fetch(`${magnetic.origin}/signin/dev`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ user }).toString(), redirect: 'manual' });
        return (response.headers.get('set-cookie') ?? '').split(';')[0] as string;
    };

    beforeAll(async () => {
        test = await edgeTestDatabase();
        magnetic = await startTestEdge({
            systemSeed: TEST_SYSTEM_SEED,
            database: test.db,
            host: '127.0.0.1',
            port: 0,
            report: { info: () => undefined },
            devUsers: ['alice', 'bob'],
            starter: 'none',
            browser: noClient,
            mailer
        });
        // who runs the server is a setting
        await magnetic.settings.save({ ...magnetic.settings.record, operator: 'Example Operator', contactEmail: 'feedback@magnetic.example' });
        alice = await signIn('alice');
        bob = await signIn('bob');
        aliceId = (await magnetic.sessions.find(alice.split('=')[1] as string))?.userId as string;
        await editAccount(magnetic, aliceId, { email: 'alice@example.com' });
        const orgId = ((await (await send('/orgs', alice, 'POST', { name: 'Acme', slug: 'acme' })).json()) as { id: string }).id;
        appId = ((await (await send(`/orgs/${orgId}/apps`, alice, 'POST', { name: 'Tickets' })).json()) as { id: string }).id;
    }, 60_000);

    afterAll(async () => {
        await magnetic.stop();
        await test.drop();
    });

    it('should keep a feature request with where it came from, and email it to whoever runs the server', async () => {
        // Act
        const response = await send(`/edit/${appId}/feedback`, alice, 'POST', { kind: 'feature', text: '  Let me undo a change\nfrom the chat  ', context: { size: 'phone', language: 'en', secret: 'dropped' } }, { 'User-Agent': 'TestBrowser/1.0' });

        // Assert
        expect(response.status).toBe(200);
        const [entry] = await magnetic.stores.feedback.latest();
        expect(entry).toMatchObject({ kind: 'feature', text: 'Let me undo a change\nfrom the chat', userId: aliceId, userName: 'alice', email: 'alice@example.com', appId, appName: 'tickets', context: { size: 'phone', language: 'en' }, userAgent: 'TestBrowser/1.0' });
        await expect.poll(() => delivery.sent.length).toBe(1);
        expect(delivery.sent[0]).toMatchObject({ to: ['feedback@magnetic.example'], replyTo: ['alice@example.com'], subject: expect.stringContaining('feature request') });
        expect(delivery.sent[0]?.text).toContain('Feature request from alice <alice@example.com>, in the app tickets');
        expect(delivery.sent[0]?.text).toContain(`app: ${appId}`);
        expect(delivery.sent[0]?.text).toContain('browser: TestBrowser/1.0');
    });

    it('should refuse an empty message, an unknown kind, someone who may not edit the app, and too many in an hour', async () => {
        // Act + Assert
        expect((await send(`/edit/${appId}/feedback`, alice, 'POST', { kind: 'bug', text: '   ' })).status).toBe(400);
        expect((await send(`/edit/${appId}/feedback`, alice, 'POST', { kind: 'praise', text: 'Lovely' })).status).toBe(400);
        expect((await send(`/edit/${appId}/feedback`, alice, 'POST', { kind: 'bug', text: 'x'.repeat(4001) })).status).toBe(400);
        expect((await send(`/edit/${appId}/feedback`, bob, 'POST', { kind: 'bug', text: 'Not my app' })).status).toBe(404);
        const sent = await magnetic.stores.feedback.sentLastHour(aliceId);
        for (let index = sent; index < FEEDBACK_PER_HOUR; index++) expect((await send(`/edit/${appId}/feedback`, alice, 'POST', { kind: 'bug', text: `Bug ${index}` })).status).toBe(200);
        const tooMany = await send(`/edit/${appId}/feedback`, alice, 'POST', { kind: 'bug', text: 'One more' });
        expect(tooMany.status).toBe(429);
    });

    it('should word the email with the kind, the first line as its subject, the sender and the app', () => {
        // Act
        const message = feedbackMessage({ to: 'ops@example.com', kind: 'bug', text: 'The chart is blank on a phone\nIt shows after a reload', fromName: 'Ada', fromEmail: 'ada@example.com', appName: 'Sales', context: { size: 'phone' } }, 'Magnetic');

        // Assert
        expect(message.subject).toBe('Magnetic bug: The chart is blank on a phone');
        expect(message.text).toBe('Bug from Ada <ada@example.com>, in the app Sales:\n\nThe chart is blank on a phone\nIt shows after a reload\n\nsize: phone');
    });
});
