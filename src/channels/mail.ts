import { randomBytes } from 'node:crypto';

/** A header value: plain ASCII as it is, anything else as an RFC 2047 encoded word; never a line break */
export function headerText(value: string): string {
    const flat = value.replace(/[\r\n]+/g, ' ');
    return /^[\x20-\x7e]*$/.test(flat) ? flat : `=?UTF-8?B?${Buffer.from(flat, 'utf8').toString('base64')}?=`;
}

/** The address of a header's first mailbox: `Name <a@b.c>` or `a@b.c` */
export function addressOf(value: string | undefined): string {
    const text = value ?? '';
    const angled = /<([^<>\s]+@[^<>\s]+)>/.exec(text);
    if (angled !== null) return angled[1] as string;
    return /[^\s<>,;"]+@[^\s<>,;"]+/.exec(text)?.[0] ?? text.trim();
}

/** A new Message-ID for a domain, without its angle brackets */
export const newMessageId = (domain: string): string => `${randomBytes(12).toString('hex')}@${domain.replace(/[^A-Za-z0-9.-]/g, '') || 'statenet.invalid'}`;

/** A Message-ID with its angle brackets */
export const angled = (id: string): string => (id.startsWith('<') ? id : `<${id}>`);

/** A plain-text message as RFC 5322, base64url as the Gmail API takes it */
export function rawMessage(fields: { readonly to: string; readonly subject?: string; readonly body: string; readonly messageId: string; readonly replyTo?: string }): string {
    const headers = [
        `To: ${headerText(fields.to)}`,
        `Subject: ${headerText(fields.subject ?? '')}`,
        `Message-ID: ${angled(fields.messageId)}`,
        ...(fields.replyTo === undefined ? [] : [`In-Reply-To: ${angled(fields.replyTo)}`, `References: ${angled(fields.replyTo)}`]),
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=UTF-8',
        'Content-Transfer-Encoding: base64'
    ];
    const body = Buffer.from(fields.body, 'utf8').toString('base64').replace(/.{1,76}/g, '$&\r\n');
    return Buffer.from(`${headers.join('\r\n')}\r\n\r\n${body}`, 'utf8').toString('base64url');
}
