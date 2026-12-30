import { timingSafeEqual } from 'node:crypto';
import type { HookVerifier } from '@punyts/statenet/edge';

/**
 * A mailbox's pushes carry no signature (Gmail's Pub/Sub push, a JMAP push): the hook's address carries its secret as
 * `token` in the query, which only the provider was given, and it is compared in constant time
 */
export const mailTokenVerifier: HookVerifier = {
    name: 'mail-token',
    verify(request, secret) {
        if (secret === undefined || secret === '') return false;
        const given = Buffer.from(new URL(request.url).searchParams.get('token') ?? '');
        const expected = Buffer.from(secret);
        return given.length === expected.length && timingSafeEqual(given, expected);
    }
};
