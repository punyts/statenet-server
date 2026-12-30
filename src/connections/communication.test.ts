import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PreviewBrowser, UiToolDefinition } from '@punyts/statenet/stateui';
import { SEED_OWNERS, seedDirOf } from '@punyts/statenet';
import { fixedTemplates, templateOf } from '@punyts/statenet/edge';
import type { ConnectionTemplate } from '@punyts/statenet/edge';
import type { TestDatabase } from '@punyts/statenet-pg/testing';
import { edgeTestDatabase } from '../testing/testDb.js';
import { startPgEdge } from '../backend.js';
import type { RunningPgEdge } from '../backend.js';
import { TEST_SYSTEM_SEED } from '../testing/product.js';

const COMMUNICATION = ['gmail', 'jmap', 'twilio-sms', 'twilio-voice', 'deepgram', 'elevenlabs'];
const AUTH_TOKEN = 'twilio-auth-token';

/** The library's communication templates, the records of its seed */
const templates = await (async () => {
    const part = JSON.parse(readFileSync(join(seedDirOf(SEED_OWNERS.library), 'data', 'universal.connection.templates.json'), 'utf8')) as { data: { records: Record<string, unknown> } };
    const library = fixedTemplates(Object.values(part.data.records).flatMap((record) => templateOf(record) ?? []));
    const found = new Map<string, ConnectionTemplate>();
    for (const name of COMMUNICATION) {
        const template = await library.named(name);
        if (template !== undefined) found.set(name, template);
    }
    return found;
})();

const silent = { info: () => undefined };
const noClient: PreviewBrowser = {
    open: async () => ({ rendered: false }),
    screenshot: async () => {
        throw new Error('no browser');
    },
    close: async () => undefined
} as unknown as PreviewBrowser;

async function tool(tools: readonly UiToolDefinition[], name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const outcome = await tools.find((candidate) => candidate.name === name)?.run(args as never);
    if (outcome === undefined || outcome.isError) throw new Error(`${name}: ${JSON.stringify(outcome?.body)}`);
    return outcome.body as Record<string, unknown>;
}

/** Twilio's signature: HMAC-SHA1 over the address and each form field name and value sorted by name, base64 */
function twilioSignature(url: string, form: Record<string, string>, token: string): string {
    const base = url + Object.keys(form).sort().map((name) => `${name}${form[name] as string}`).join('');
    return createHmac('sha1', token).update(base).digest('base64');
}

describe('The library communication templates over HTTP', () => {
    let test: TestDatabase;
    let magnetic: RunningPgEdge;
    let aliceId = '';
    let tools: readonly UiToolDefinition[];

    /** A connection made from a template, with each of its hooks (an OAuth client's id as connection_take asks for it); answers the hooks by name */
    const take = async (name: string): Promise<Record<string, string>> => {
        const template = templates.get(name);
        if (template === undefined) throw new Error(`no ${name} template in the library`);
        const made = await magnetic.connections.create(aliceId, aliceId, { name, baseUrl: template.baseUrl, auth: template.auth.kind === 'oauth-code' ? { ...template.auth, clientId: 'client-1' } : template.auth, ...(template.headers !== undefined && { headers: template.headers }) });
        for (const endpoint of template.endpoints) await magnetic.connections.setEndpoint(made.id, endpoint);
        const hooks: Record<string, string> = {};
        for (const input of template.hooks ?? []) {
            const hook = await magnetic.connections.setHook(made.id, input);
            await magnetic.connections.setHookSecret(made.id, hook.id, AUTH_TOKEN);
            hooks[input.name] = hook.id;
        }
        return hooks;
    };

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
            browser: noClient,
            secretKey: 'a-test-secret-key-of-length',
            connectionGuard: { allowHttp: true, allowPrivate: true }
        });
        const signedIn = await fetch(`${magnetic.origin}/signin/dev`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'user=alice', redirect: 'manual' });
        const cookie = (signedIn.headers.get('set-cookie') ?? '').split(';')[0] as string;
        aliceId = (await magnetic.sessions.find(cookie.split('=')[1] as string))?.userId as string;
        tools = magnetic.toolsOf(await magnetic.workspaces.get(aliceId));
        await tool(tools, 'ui_model_write', { model: 'text-in', operations: ['from', 'to', 'body'].map((field) => ({ op: 'set', field, type: 'string' })) });
        await tool(tools, 'ui_data_write', { dataset: 'texts-in', model: 'text-in', operations: [{ op: 'set', path: 'seed', value: { from: '', to: '', body: '' } }] });
    }, 60_000);

    afterAll(async () => {
        await magnetic.stop();
        await test.drop();
    });

    it('should take every communication template with its endpoints and hooks', async () => {
        // Arrange
        const names = COMMUNICATION.filter((name) => name !== 'twilio-sms' && name !== 'twilio-voice');

        // Act
        const taken = await Promise.all(names.map(async (name) => Object.keys(await take(name))));

        // Assert
        expect([...templates.keys()].sort()).toEqual([...COMMUNICATION].sort());
        expect(taken).toEqual([['pushes'], ['pushes'], [], []]);
    });

    it('should store a Twilio-signed inbound text by its MessageSid, answer it with TwiML and refuse a forged one', async () => {
        // Arrange
        const hooks = await take('twilio-sms');
        const url = `${magnetic.origin}/hooks/${hooks['inbound'] as string}`;
        const form = { MessageSid: 'SM1', From: '+15550199', To: '+15550100', Body: 'Running late', AccountSid: 'AC1' };
        const post = (signature: string) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Twilio-Signature': signature }, body: new URLSearchParams(form).toString() });

        // Act
        const forged = await post(twilioSignature(url, form, 'another-token'));
        const answer = await post(twilioSignature(url, form, AUTH_TOKEN));
        const reply = await answer.text();
        let record: Record<string, unknown> | undefined;
        for (let tries = 0; tries < 50 && record === undefined; tries++) {
            await new Promise((resolve) => setTimeout(resolve, 100));
            const found = (await tool(tools, 'ui_data_query', { dataset: 'texts-in' })) as { records?: { key: string; record: Record<string, unknown> }[] };
            record = found.records?.find((each) => each.key === 'SM1')?.record;
        }

        // Assert
        expect(forged.status).toBeGreaterThanOrEqual(400);
        expect(answer.status).toBe(200);
        expect(answer.headers.get('content-type')).toContain('text/xml');
        expect(reply).toBe('<Response/>');
        expect(record).toEqual({ from: '+15550199', to: '+15550100', body: 'Running late' });
    });

    it('should answer a Twilio call with TwiML that plays a media link and records the caller', async () => {
        // Arrange
        const hooks = await take('twilio-voice');
        const url = `${magnetic.origin}/hooks/${hooks['calls'] as string}`;
        const form = { CallSid: 'CA1', From: '+15550199', To: '+15550100', CallStatus: 'ringing', AccountSid: 'AC1' };

        // Act
        const answer = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Twilio-Signature': twilioSignature(url, form, AUTH_TOKEN) }, body: new URLSearchParams(form).toString() });
        const reply = await answer.text();

        // Assert
        expect(answer.status).toBe(200);
        expect(reply).toMatch(/^<Response><Play>[^<]*\/media\/links\/[^<]+<\/Play><Record maxLength="30" timeout="3" playBeep="false"\/><\/Response>$/);
    });
});
