import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PreviewBrowser, UiToolDefinition } from '@punyts/statenet/stateui';
import { connectionTools } from '@punyts/statenet/edge';
import type { TestDatabase } from '@punyts/statenet-pg/testing';
import { edgeTestDatabase } from '../testing/testDb.js';
import { startPgEdge } from '../backend.js';
import type { RunningPgEdge } from '../backend.js';
import { TEST_SYSTEM_SEED } from '../testing/product.js';
import { communicationAdapters } from './index.js';

const silent = { info: () => undefined };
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

/** Twilio's signature of a form post */
const twilioSignature = (token: string, url: string, fields: Record<string, string>): string =>
    createHmac('sha1', token)
        .update(url + Object.keys(fields).sort().map((name) => name + fields[name]).join(''))
        .digest('base64');

describe('Channels over HTTP', () => {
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
            browser: noBrowser,
            secretKey: 'a-test-secret-key-of-length',
            connectionGuard: { allowHttp: true, allowPrivate: true },
            communication: communicationAdapters()
        });
        const signedIn = await fetch(`${magnetic.origin}/signin/dev`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'user=alice', redirect: 'manual' });
        const cookie = (signedIn.headers.get('set-cookie') ?? '').split(';')[0] as string;
        aliceId = (await magnetic.sessions.find(cookie.split('=')[1] as string))?.userId as string;
        tools = magnetic.toolsOf(await magnetic.workspaces.get(aliceId));
        const fields = ['channel', 'direction', 'contentKind', 'from', 'to', 'body', 'sentAt'].map((field) => ({ op: 'set', field, type: 'string' }));
        await tool(tools, 'ui_model_write', { model: 'text', operations: fields });
        await tool(tools, 'ui_data_write', { dataset: 'texts', model: 'text', operations: [{ op: 'set', path: 'seed', value: { channel: 'sms', direction: 'outbound', contentKind: 'text', from: '', to: '', body: '', sentAt: '' } }] });
    }, 60_000);

    afterAll(async () => {
        await magnetic.stop();
        await test.drop();
    });

    it('should take Twilio texts, verify a signed inbound text, answer TwiML and deliver it as a message record', async () => {
        // Arrange
        const agentTools = connectionTools(magnetic.connections, aliceId, aliceId, async () => true);
        await tool(agentTools, 'connection_take', { template: 'twilio-sms', name: 'texts', channel: { messages: 'texts', deliveries: 'deliveries' } });
        const connection = (await magnetic.connections.get(aliceId, 'texts'))!;
        const hook = connection.hooks[0]!;
        await magnetic.connections.setHookSecret(connection.id, hook.id, 'auth-token');
        const url = `${magnetic.origin}/hooks/${hook.id}`;
        const fields = { MessageSid: 'SM0001', SmsStatus: 'received', From: '+15552223333', To: '+15550001111', Body: 'Table for two at eight?' };
        const post = (signature: string) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Twilio-Signature': signature }, body: new URLSearchParams(fields).toString() });

        // Act
        const refused = await post('bm90LWl0');
        const answer = await post(twilioSignature('auth-token', url, fields));
        const twiml = await answer.text();
        let records: { key: string; record: Record<string, unknown> }[] = [];
        for (let tries = 0; tries < 50 && records.length < 2; tries++) {
            await new Promise((resolve) => setTimeout(resolve, 100));
            records = ((await tool(tools, 'ui_data_query', { dataset: 'texts' })) as { records?: typeof records }).records ?? [];
        }

        // Assert
        expect(hook.check).toEqual({ kind: 'adapter', adapter: 'twilio' });
        expect(hook.deliver).toMatchObject({ kind: 'channel', messages: 'texts', deliveries: 'deliveries' });
        expect(refused.status).toBe(401);
        expect(answer.status).toBe(200);
        expect(answer.headers.get('content-type')).toContain('text/xml');
        expect(twiml).toContain('<Response></Response>');
        const received = records.find((each) => each.key.startsWith('in-'));
        expect(received?.record).toMatchObject({ channel: 'sms', direction: 'inbound', contentKind: 'text', from: '+15552223333', to: '+15550001111', body: 'Table for two at eight?' });
    });
});
