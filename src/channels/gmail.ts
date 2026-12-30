import { CallRefused, jsonOf } from '@punyts/statenet/edge';
import type { ChannelEvent, EdgeChannel, ProviderAccess } from '@punyts/statenet/edge';
import { addressOf, angled, newMessageId, rawMessage } from './mail.js';
import { mailTokenVerifier } from './mailToken.js';

interface GmailPart {
    readonly mimeType?: string;
    readonly body?: { readonly data?: string };
    readonly parts?: readonly GmailPart[];
    readonly headers?: ReadonlyArray<{ readonly name: string; readonly value: string }>;
}

interface GmailMessage {
    readonly id: string;
    readonly labelIds?: readonly string[];
    readonly internalDate?: string;
    readonly payload?: GmailPart;
}

/** The text of a message: its first text/plain part, decoded */
function plainText(part: GmailPart | undefined): string | undefined {
    if (part === undefined) return undefined;
    if (part.mimeType === 'text/plain' && part.body?.data !== undefined) return Buffer.from(part.body.data, 'base64url').toString('utf8');
    for (const child of part.parts ?? []) {
        const found = plainText(child);
        if (found !== undefined) return found;
    }
    return undefined;
}

const header = (message: GmailMessage, name: string): string | undefined => message.payload?.headers?.find((each) => each.name.toLowerCase() === name.toLowerCase())?.value;

const authorized = async (access: ProviderAccess): Promise<Record<string, string>> => ({ Authorization: `Bearer ${await access.bearer()}` });

/**
 * A person's own Gmail as an email channel: sends through `messages.send` with a Message-ID of its own (the delivery's
 * provider id, which an answer's In-Reply-To names), and reads the Pub/Sub pushes of a mailbox watch through the
 * mailbox's history from its cursor. Gmail sends no delivery reports: a sent message stays sent
 */
export const gmail: EdgeChannel = {
    name: 'gmail',
    channel: 'email',
    verifier: mailTokenVerifier,
    async send(message, access) {
        const headers = { ...(await authorized(access)), 'Content-Type': 'application/json' };
        const profile = jsonOf(await access.call({ method: 'GET', url: '/users/me/profile', headers }), 'Gmail') as { emailAddress?: string };
        const messageId = newMessageId((profile.emailAddress ?? '').split('@')[1] ?? '');
        const raw = rawMessage({ to: message.to, ...(message.subject !== undefined && { subject: message.subject }), body: message.body, messageId, ...(message.replyTo !== undefined && { replyTo: message.replyTo }) });
        const sent = jsonOf(await access.call({ method: 'POST', url: '/users/me/messages/send', headers, body: JSON.stringify({ raw }) }), 'Gmail') as { id?: unknown };
        if (typeof sent.id !== 'string') throw new CallRefused('Gmail: the answer has no message id.');
        return { providerId: angled(messageId), state: 'sent' };
    },
    async receive(body, access) {
        const data = (body as { message?: { data?: unknown } } | null)?.message?.data;
        if (typeof data !== 'string') return [];
        let pushed: { historyId?: unknown };
        try {
            pushed = JSON.parse(Buffer.from(data, 'base64').toString('utf8')) as { historyId?: unknown };
        } catch {
            return [];
        }
        const latest = pushed.historyId === undefined ? undefined : String(pushed.historyId);
        if (latest === undefined) return [];
        const cursor = await access.cursor();
        if (cursor === undefined) {
            await access.keepCursor(latest);
            return [];
        }
        const headers = await authorized(access);
        const answer = await access.call({ method: 'GET', url: `/users/me/history?startHistoryId=${encodeURIComponent(cursor)}&historyTypes=messageAdded&labelId=INBOX`, headers });
        // A cursor Gmail no longer keeps starts again from now
        if (answer.status === 404) {
            await access.keepCursor(latest);
            return [];
        }
        const history = jsonOf(answer, 'Gmail') as { history?: ReadonlyArray<{ messagesAdded?: ReadonlyArray<{ message?: { id?: string } }> }>; historyId?: unknown };
        const ids = [...new Set((history.history ?? []).flatMap((entry) => (entry.messagesAdded ?? []).map((added) => added.message?.id)).filter((id): id is string => typeof id === 'string'))];
        const events: ChannelEvent[] = [];
        for (const id of ids) {
            const message = jsonOf(await access.call({ method: 'GET', url: `/users/me/messages/${encodeURIComponent(id)}?format=full`, headers }), 'Gmail') as GmailMessage;
            if (message.labelIds?.includes('SENT') === true || message.labelIds?.includes('DRAFT') === true) continue;
            const inReplyTo = header(message, 'In-Reply-To');
            const subject = header(message, 'Subject');
            events.push({
                kind: 'message',
                providerId: header(message, 'Message-ID') ?? message.id,
                from: addressOf(header(message, 'From')),
                to: addressOf(header(message, 'To')),
                ...(subject !== undefined && { subject }),
                body: plainText(message.payload) ?? '',
                sentAt: new Date(Number(message.internalDate ?? Date.now())).toISOString(),
                ...(inReplyTo !== undefined && { inReplyTo: inReplyTo.trim() })
            });
        }
        await access.keepCursor(history.historyId === undefined ? latest : String(history.historyId));
        return events;
    },
    async watch(access, params) {
        const topic = params['topic'];
        if (topic === undefined || !/^projects\/[^/]+\/topics\/[^/]+$/.test(topic)) throw new CallRefused('A Gmail watch names its Pub/Sub topic: topic "projects/<project>/topics/<topic>".');
        const watched = jsonOf(
            await access.call({ method: 'POST', url: '/users/me/watch', headers: { ...(await authorized(access)), 'Content-Type': 'application/json' }, body: JSON.stringify({ topicName: topic, labelIds: ['INBOX'] }) }),
            'Gmail'
        ) as { historyId?: unknown };
        if (watched.historyId !== undefined) await access.keepCursor(String(watched.historyId));
    }
};
