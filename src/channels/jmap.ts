import { CallRefused, jsonOf } from '@punyts/statenet/edge';
import type { ChannelEvent, EdgeChannel, ProviderAccess } from '@punyts/statenet/edge';
import { newMessageId } from './mail.js';
import { mailTokenVerifier } from './mailToken.js';

const USING = ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail', 'urn:ietf:params:jmap:submission'];

interface Session {
    readonly apiUrl: string;
    readonly accountId: string;
    readonly headers: Record<string, string>;
}

/** The session (the connection's base URL): where its API is and the mail account */
async function session(access: ProviderAccess): Promise<Session> {
    const headers = { Authorization: `Bearer ${access.secret('key')}`, 'Content-Type': 'application/json' };
    const found = jsonOf(await access.call({ method: 'GET', url: access.baseUrl, headers }), 'JMAP') as { apiUrl?: unknown; primaryAccounts?: Record<string, string> };
    const accountId = found.primaryAccounts?.['urn:ietf:params:jmap:mail'];
    if (typeof found.apiUrl !== 'string' || accountId === undefined) throw new CallRefused('JMAP: the session names no API or mail account.');
    return { apiUrl: found.apiUrl, accountId, headers };
}

type Invocation = [string, Record<string, unknown>, string];

/** One API request: its method calls' answers by call id; a method error is refused by its type, never its values */
async function api(access: ProviderAccess, at: Session, calls: Invocation[]): Promise<Record<string, Record<string, unknown>>> {
    const answer = jsonOf(await access.call({ method: 'POST', url: at.apiUrl, headers: at.headers, body: JSON.stringify({ using: USING, methodCalls: calls }) }), 'JMAP') as { methodResponses?: Invocation[] };
    const byId: Record<string, Record<string, unknown>> = {};
    for (const [name, result, id] of answer.methodResponses ?? []) {
        if (name === 'error') throw new CallRefused(`JMAP: ${String(result['type'] ?? 'error')}.`);
        byId[id] = result;
    }
    return byId;
}

const first = (value: unknown): string | undefined => (Array.isArray(value) && typeof value[0] === 'string' ? value[0] : undefined);
const emailOf = (value: unknown): string => (Array.isArray(value) && typeof (value[0] as { email?: unknown })?.email === 'string' ? (value[0] as { email: string }).email : '');

/**
 * A JMAP mailbox (RFC 8620, 8621) as an email channel: sends with Email/set and EmailSubmission/set from the account's
 * first identity, filed in its Sent mailbox, with a Message-ID of its own; reads pushes (RFC 8620 7.2) through
 * Email/changes from its cursor, keeping what arrived in the Inbox; answers a push subscription's verification. Its
 * `watch` makes the push subscription to the channel hook
 */
/** The rounds of Email/changes one push reads */
const MAX_CHANGE_ROUNDS = 20;

export const jmap: EdgeChannel = {
    name: 'jmap',
    channel: 'email',
    verifier: mailTokenVerifier,
    async send(message, access) {
        const at = await session(access);
        const looked = await api(access, at, [
            ['Identity/get', { accountId: at.accountId }, 'i'],
            ['Mailbox/query', { accountId: at.accountId, filter: { role: 'sent' } }, 'm']
        ]);
        const identity = (looked['i']?.['list'] as Array<{ id: string; email: string }> | undefined)?.[0];
        const sent = first(looked['m']?.['ids']);
        if (identity === undefined || sent === undefined) throw new CallRefused('JMAP: the account has no identity or Sent mailbox.');
        const messageId = newMessageId(identity.email.split('@')[1] ?? '');
        const answer = await api(access, at, [
            [
                'Email/set',
                {
                    accountId: at.accountId,
                    create: {
                        draft: {
                            mailboxIds: { [sent]: true },
                            keywords: { $seen: true },
                            from: [{ email: identity.email }],
                            to: [{ email: message.to }],
                            subject: message.subject ?? '',
                            messageId: [messageId],
                            ...(message.replyTo !== undefined && { inReplyTo: [message.replyTo], references: [message.replyTo] }),
                            bodyValues: { body: { value: message.body } },
                            textBody: [{ partId: 'body', type: 'text/plain' }]
                        }
                    }
                },
                'e'
            ],
            ['EmailSubmission/set', { accountId: at.accountId, create: { send: { identityId: identity.id, emailId: '#draft' } } }, 's']
        ]);
        if ((answer['s']?.['created'] as Record<string, unknown> | undefined)?.['send'] === undefined) throw new CallRefused('JMAP: the message was not submitted.');
        return { providerId: messageId, state: 'sent' };
    },
    async receive(body, access) {
        const push = (body ?? {}) as { '@type'?: string; pushSubscriptionId?: string; verificationCode?: string };
        const at = await session(access);
        if (push['@type'] === 'PushVerification' && typeof push.pushSubscriptionId === 'string' && typeof push.verificationCode === 'string') {
            await api(access, at, [['PushSubscription/set', { update: { [push.pushSubscriptionId]: { verificationCode: push.verificationCode } } }, 'v']]);
            return { events: [] };
        }
        if (push['@type'] !== 'StateChange') return { events: [] };
        const cursor = await access.cursor();
        if (cursor === undefined) {
            const now = await api(access, at, [['Email/get', { accountId: at.accountId, ids: [] }, 'g']]);
            return { events: [], ...(typeof now['g']?.['state'] === 'string' && { cursor: now['g']['state'] }) };
        }
        const events: ChannelEvent[] = [];
        let since = cursor;
        // Every round of changes since the cursor, while the server says it has more
        for (let round = 0; round < MAX_CHANGE_ROUNDS; round += 1) {
            const changed = await api(access, at, [
                ['Email/changes', { accountId: at.accountId, sinceState: since }, 'c'],
                [
                    'Email/get',
                    {
                        accountId: at.accountId,
                        '#ids': { resultOf: 'c', name: 'Email/changes', path: '/created' },
                        properties: ['id', 'from', 'to', 'subject', 'messageId', 'inReplyTo', 'receivedAt', 'mailboxIds', 'textBody', 'bodyValues'],
                        fetchTextBodyValues: true
                    },
                    'g'
                ],
                ['Mailbox/query', { accountId: at.accountId, filter: { role: 'inbox' } }, 'm']
            ]);
            const inbox = first(changed['m']?.['ids']);
            for (const email of (changed['g']?.['list'] as Array<Record<string, unknown>> | undefined) ?? []) {
                if (inbox === undefined || (email['mailboxIds'] as Record<string, boolean> | undefined)?.[inbox] !== true) continue;
                const part = first((email['textBody'] as Array<{ partId?: string }> | undefined)?.map((each) => each.partId));
                const text = part === undefined ? '' : ((email['bodyValues'] as Record<string, { value?: string }> | undefined)?.[part]?.value ?? '');
                const inReplyTo = first(email['inReplyTo']);
                const messageId = first(email['messageId']);
                events.push({
                    kind: 'message',
                    // The server's own email id keys the message; the sender-chosen Message-ID only threads answers
                    providerId: String(email['id']),
                    ...(messageId !== undefined && { messageId }),
                    from: emailOf(email['from']),
                    to: emailOf(email['to']),
                    ...(typeof email['subject'] === 'string' && { subject: email['subject'] }),
                    body: text,
                    sentAt: typeof email['receivedAt'] === 'string' ? email['receivedAt'] : new Date().toISOString(),
                    ...(inReplyTo !== undefined && { inReplyTo })
                });
            }
            if (typeof changed['c']?.['newState'] !== 'string') break;
            since = changed['c']['newState'];
            if (changed['c']['hasMoreChanges'] !== true) break;
        }
        return { events, ...(since !== cursor && { cursor: since }) };
    },
    async watch(access) {
        const url = access.hookUrl();
        if (url === undefined) throw new CallRefused('JMAP: the connection has no channel hook to push to.');
        const at = await session(access);
        const now = await api(access, at, [
            ['PushSubscription/set', { create: { push: { deviceClientId: 'statenet-channel', url, types: ['Email'] } } }, 'p'],
            ['Email/get', { accountId: at.accountId, ids: [] }, 'g']
        ]);
        if ((now['p']?.['created'] as Record<string, unknown> | undefined)?.['push'] === undefined) throw new CallRefused('JMAP: the push subscription was not made.');
        if (typeof now['g']?.['state'] === 'string') await access.keepCursor(now['g']['state']);
    }
};
