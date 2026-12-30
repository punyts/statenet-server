import type { ProviderAccess, ProviderAnswer, ProviderRequest } from '@punyts/statenet/edge';

/** A recorded answer: JSON, or raw bytes with their content type */
export type Recorded = { readonly status?: number; readonly json?: unknown; readonly bytes?: Buffer; readonly contentType?: string };

/** A provider access for adapter tests: it records each request and answers from a list of recorded answers, in order */
export interface TestAccess extends ProviderAccess {
    readonly requests: ProviderRequest[];
    readonly kept: string[];
}

export function testAccess(options: { readonly baseUrl: string; readonly secrets?: Record<string, string>; readonly answers: Recorded[]; readonly cursor?: string; readonly hookUrl?: string }): TestAccess {
    const requests: ProviderRequest[] = [];
    const kept: string[] = [];
    const answers = [...options.answers];
    let cursor = options.cursor;
    return {
        baseUrl: options.baseUrl,
        requests,
        kept,
        secret: (name) => {
            const value = options.secrets?.[name];
            if (value === undefined) throw new Error(`no secret ${name}`);
            return value;
        },
        bearer: async () => 'oauth-token',
        call: async (request): Promise<ProviderAnswer> => {
            requests.push(request);
            const next = answers.shift();
            if (next === undefined) throw new Error('no recorded answer left');
            const bytes = next.bytes ?? Buffer.from(JSON.stringify(next.json ?? {}));
            return { status: next.status ?? 200, contentType: next.contentType ?? 'application/json', headers: {}, bytes, text: bytes.toString('utf8') };
        },
        hookUrl: () => options.hookUrl,
        cursor: async () => cursor,
        keepCursor: async (value) => {
            kept.push(value);
            cursor = value;
        }
    };
}
