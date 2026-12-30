import { testAccess } from '../testing/providerAccess.js';
import { gmail } from './gmail.js';
import { jmap } from './jmap.js';
import { addressOf, headerText, rawMessage } from './mail.js';
import { mailTokenVerifier } from './mailToken.js';

const GMAIL = 'https://gmail.googleapis.com/gmail/v1';
const pushOf = (historyId: string) => ({ message: { data: Buffer.from(JSON.stringify({ emailAddress: 'ana@example.com', historyId })).toString('base64'), messageId: '1' }, subscription: 'projects/p/subscriptions/s' });
const decoded = (raw: string): string => Buffer.from(raw, 'base64url').toString('utf8');

describe('mail', () => {
    it('should write a plain-text message with encoded headers, its own Message-ID and the reply headers', () => {
        // Arrange
        const fields = { to: 'bo@example.com', subject: 'Café\r\nBcc: x@y', body: 'Hello', messageId: 'abc@example.com', replyTo: '<prev@example.com>' };

        // Act
        const message = decoded(rawMessage(fields));

        // Assert
        expect(message).toContain(`Subject: ${headerText('Café Bcc: x@y')}`);
        expect(message).not.toContain('\r\nBcc:');
        expect(message).toContain('Message-ID: <abc@example.com>');
        expect(message).toContain('In-Reply-To: <prev@example.com>');
        expect(message).toContain(Buffer.from('Hello').toString('base64'));
        expect(addressOf('Ana B <ana@example.com>')).toBe('ana@example.com');
    });

    it('should accept the hook token only when it matches', () => {
        // Arrange
        const request = (url: string) => ({ method: 'POST', url, headers: {}, body: Buffer.from('{}') });

        // Act
        const good = mailTokenVerifier.verify(request('https://edge.example/hooks/h1?token=secret-1'), 'secret-1');
        const bad = mailTokenVerifier.verify(request('https://edge.example/hooks/h1?token=secret-2'), 'secret-1');
        const none = mailTokenVerifier.verify(request('https://edge.example/hooks/h1'), 'secret-1');

        // Assert
        expect([good, bad, none]).toEqual([true, false, false]);
    });
});

describe('gmail', () => {
    it('should send through messages.send with a bearer token, its provider id the Message-ID', async () => {
        // Arrange
        const access = testAccess({ baseUrl: GMAIL, answers: [{ json: { emailAddress: 'ana@example.com', messagesTotal: 3 } }, { json: { id: '18c1', threadId: '18c1', labelIds: ['SENT'] } }] });

        // Act
        const sent = await gmail.send({ to: 'bo@example.com', subject: 'Hi', body: 'Hello', replyTo: '<prev@mail.example>' }, access);

        // Assert
        const [profile, send] = access.requests;
        expect(profile?.url).toBe('/users/me/profile');
        expect(send?.url).toBe('/users/me/messages/send');
        expect(send?.headers?.['Authorization']).toBe('Bearer oauth-token');
        const raw = decoded((JSON.parse(String(send?.body)) as { raw: string }).raw);
        expect(sent.state).toBe('sent');
        expect(sent.providerId).toMatch(/^<[0-9a-f]{24}@example\.com>$/);
        expect(raw).toContain(`Message-ID: ${sent.providerId}`);
        expect(raw).toContain('In-Reply-To: <prev@mail.example>');
    });

    it('should take the first push as its cursor, then read new Inbox mail from the history, keyed by Gmail\'s id, and skip what it sent', async () => {
        // Arrange
        const message = (id: string, labels: string[], from: string) => ({
            json: {
                id,
                labelIds: labels,
                internalDate: '1767000000000',
                payload: {
                    mimeType: 'multipart/alternative',
                    headers: [{ name: 'From', value: from }, { name: 'To', value: 'ana@example.com' }, { name: 'Subject', value: 'Re: Hi' }, { name: 'Message-ID', value: `<${id}@mail.example>` }, { name: 'In-Reply-To', value: '<mine@example.com>' }],
                    parts: [{ mimeType: 'text/html', body: { data: Buffer.from('<p>x</p>').toString('base64url') } }, { mimeType: 'text/plain', body: { data: Buffer.from('Sounds good').toString('base64url') } }]
                }
            }
        });
        const access = testAccess({
            baseUrl: GMAIL,
            answers: [{ json: { history: [{ id: '101', messagesAdded: [{ message: { id: 'm1' } }, { message: { id: 'm2' } }] }], historyId: '105' } }, message('m1', ['INBOX', 'UNREAD'], 'Bo <bo@example.com>'), message('m2', ['SENT'], 'ana@example.com')]
        });

        // Act
        const first = await gmail.receive(pushOf('100'), access);
        await access.keepCursor(first.cursor as string);
        const next = await gmail.receive(pushOf('105'), access);

        // Assert
        expect(first).toEqual({ events: [], cursor: '100' });
        expect(access.requests[0]?.url).toBe('/users/me/history?startHistoryId=100&historyTypes=messageAdded&labelId=INBOX');
        expect(access.requests[1]?.url).toBe('/users/me/messages/m1?format=full');
        expect(next).toEqual({
            events: [{ kind: 'message', providerId: 'm1', messageId: '<m1@mail.example>', from: 'bo@example.com', to: 'ana@example.com', subject: 'Re: Hi', body: 'Sounds good', sentAt: new Date(1767000000000).toISOString(), inReplyTo: '<mine@example.com>' }],
            cursor: '105'
        });
        expect(access.kept).toEqual(['100']);
    });

    it('should follow the history\'s pages and keep nothing itself', async () => {
        // Arrange
        const message = (id: string) => ({ json: { id, labelIds: ['INBOX'], internalDate: '1767000000000', payload: { mimeType: 'text/plain', headers: [], body: { data: Buffer.from('Hi').toString('base64url') } } } });
        const access = testAccess({
            baseUrl: GMAIL,
            cursor: '100',
            answers: [
                { json: { history: [{ id: '101', messagesAdded: [{ message: { id: 'm1' } }] }], historyId: '110', nextPageToken: 'p2' } },
                { json: { history: [{ id: '102', messagesAdded: [{ message: { id: 'm2' } }, { message: { id: 'm1' } }] }], historyId: '110' } },
                message('m1'),
                message('m2')
            ]
        });

        // Act
        const read = await gmail.receive(pushOf('110'), access);

        // Assert
        expect(access.requests[1]?.url).toBe('/users/me/history?startHistoryId=100&historyTypes=messageAdded&labelId=INBOX&pageToken=p2');
        expect(read.events.map((event) => event.providerId)).toEqual(['m1', 'm2']);
        expect(read.cursor).toBe('110');
        expect(access.kept).toEqual([]);
    });

    it('should start again from now when Gmail no longer keeps the cursor, and watch a named topic', async () => {
        // Arrange
        const access = testAccess({ baseUrl: GMAIL, cursor: '5', answers: [{ status: 404, json: { error: { code: 404 } } }, { json: { historyId: '300', expiration: '1767600000000' } }] });

        // Act
        const events = await gmail.receive(pushOf('200'), access);
        await gmail.watch!(access, { topic: 'projects/acme/topics/mail' });

        // Assert
        expect(events).toEqual({ events: [], cursor: '200' });
        expect(JSON.parse(String(access.requests[1]?.body))).toEqual({ topicName: 'projects/acme/topics/mail', labelIds: ['INBOX'] });
        expect(access.kept).toEqual(['300']);
        await expect(gmail.watch!(access, { topic: 'mail' })).rejects.toThrow('Pub/Sub topic');
    });
});

describe('jmap', () => {
    const SESSION = 'https://api.fastmail.com/jmap/session';
    const session = { json: { apiUrl: 'https://api.fastmail.com/jmap/api/', primaryAccounts: { 'urn:ietf:params:jmap:mail': 'u1' } } };

    it('should send from the first identity into Sent and submit it, its provider id the Message-ID', async () => {
        // Arrange
        const access = testAccess({
            baseUrl: SESSION,
            secrets: { key: 'fm-token' },
            answers: [
                session,
                { json: { methodResponses: [['Identity/get', { list: [{ id: 'id1', email: 'ana@example.com' }] }, 'i'], ['Mailbox/query', { ids: ['mb-sent'] }, 'm']] } },
                { json: { methodResponses: [['Email/set', { created: { draft: { id: 'e1' } } }, 'e'], ['EmailSubmission/set', { created: { send: { id: 's1' } } }, 's']] } }
            ]
        });

        // Act
        const sent = await jmap.send({ to: 'bo@example.com', subject: 'Hi', body: 'Hello', replyTo: 'prev@mail.example' }, access);

        // Assert
        const body = JSON.parse(String(access.requests[2]?.body)) as { methodCalls: [string, Record<string, any>, string][] };
        const draft = body.methodCalls[0]![1]['create']['draft'];
        expect(access.requests[0]?.headers?.['Authorization']).toBe('Bearer fm-token');
        expect(access.requests[1]?.url).toBe('https://api.fastmail.com/jmap/api/');
        expect(draft).toMatchObject({ mailboxIds: { 'mb-sent': true }, to: [{ email: 'bo@example.com' }], inReplyTo: ['prev@mail.example'], bodyValues: { body: { value: 'Hello' } } });
        expect(body.methodCalls[1]![1]['create']['send']).toEqual({ identityId: 'id1', emailId: '#draft' });
        expect(sent).toEqual({ providerId: draft.messageId[0], state: 'sent' });
    });

    it('should answer a push verification, and read created Inbox mail from the cursor', async () => {
        // Arrange
        const email = (id: string, mailbox: string) => ({ id, from: [{ email: 'bo@example.com' }], to: [{ email: 'ana@example.com' }], subject: 'Re: Hi', messageId: [`${id}@mail.example`], inReplyTo: ['mine@example.com'], receivedAt: '2026-12-29T10:00:00Z', mailboxIds: { [mailbox]: true }, textBody: [{ partId: '1' }], bodyValues: { '1': { value: 'Sounds good' } } });
        const access = testAccess({
            baseUrl: SESSION,
            secrets: { key: 'fm-token' },
            cursor: 's1',
            answers: [
                session,
                { json: { methodResponses: [['PushSubscription/set', { updated: { p1: null } }, 'v']] } },
                session,
                { json: { methodResponses: [['Email/changes', { newState: 's2', created: ['e1', 'e2'] }, 'c'], ['Email/get', { list: [email('e1', 'mb-in'), email('e2', 'mb-sent')] }, 'g'], ['Mailbox/query', { ids: ['mb-in'] }, 'm']] } }
            ]
        });

        // Act
        const verified = await jmap.receive({ '@type': 'PushVerification', pushSubscriptionId: 'p1', verificationCode: 'code-1' }, access);
        const changed = await jmap.receive({ '@type': 'StateChange', changed: { u1: { Email: 's2' } } }, access);

        // Assert
        expect(verified).toEqual({ events: [] });
        expect(JSON.parse(String(access.requests[1]?.body)).methodCalls[0][1]).toEqual({ update: { p1: { verificationCode: 'code-1' } } });
        expect(JSON.parse(String(access.requests[3]?.body)).methodCalls[0][1]).toEqual({ accountId: 'u1', sinceState: 's1' });
        expect(changed).toEqual({
            events: [{ kind: 'message', providerId: 'e1', messageId: 'e1@mail.example', from: 'bo@example.com', to: 'ana@example.com', subject: 'Re: Hi', body: 'Sounds good', sentAt: '2026-12-29T10:00:00Z', inReplyTo: 'mine@example.com' }],
            cursor: 's2'
        });
        expect(access.kept).toEqual([]);
    });

    it('should refuse a method error by its type alone', async () => {
        // Arrange
        const access = testAccess({ baseUrl: SESSION, secrets: { key: 'fm-token' }, answers: [session, { json: { methodResponses: [['error', { type: 'forbidden', description: 'secret detail' }, 'i']] } }] });

        // Act
        const sending = jmap.send({ to: 'bo@example.com', body: 'Hello' }, access);

        // Assert
        await expect(sending).rejects.toThrow('JMAP: forbidden.');
    });
});
