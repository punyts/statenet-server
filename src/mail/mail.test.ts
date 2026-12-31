import { memoryObjectStore } from '@punyts/state-sync/authority';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PreviewBrowser } from '@punyts/statenet/stateui';
import type { TestDatabase } from '@punyts/statenet-pg/testing';
import { edgeTestDatabase } from '../testing/testDb.js';
import { memoryDelivery } from '@punyts/stateui-app/core';
import { ServerMail, collection, inviteMessage, signInMessage } from '@punyts/statenet/edge';
import { editAccount, startTestEdge } from '../testing/edge.js';
import type { TestEdge } from '../testing/edge.js';
import { TEST_SYSTEM_SEED } from '../testing/product.js';

const silent = { info: () => undefined };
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

describe('Invite emails', () => {
    it('should say who invited whom to what, with the link and when it ends, and escape what people typed in the HTML', () => {
        // Act
        const message = inviteMessage({ to: 'ada@example.com', orgName: 'Acme <Labs>', inviterName: 'Ana "A" Ng', role: 'builder', link: 'https://magnetic.example/invites/abc', expiresAt: '2026-11-23T10:00:00.000Z', language: 'en' }, 'Magnetic');

        // Assert
        expect(message.subject).toBe('Ana "A" Ng invited you to Acme <Labs> on Magnetic');
        expect(message.text).toContain('as a builder');
        expect(message.text).toContain('Join Acme <Labs>: https://magnetic.example/invites/abc');
        expect(message.text).toContain('until November 23, 2026');
        expect(message.html).toContain('Acme &#60;Labs&#62;');
        expect(message.html).not.toContain('<Labs>');
        expect(message.html).toContain('href="https://magnetic.example/invites/abc"');
    });

    it('should write an invite and a sign-in link in the language it is given', () => {
        // Act
        const invite = inviteMessage({ to: 'ada@example.com', orgName: 'Acme', inviterName: 'Ana', role: 'member', link: 'https://magnetic.example/invites/abc', expiresAt: '2026-11-23T10:00:00.000Z', language: 'de' }, 'Magnetic');
        const signIn = signInMessage({ to: 'ada@example.com', link: 'https://magnetic.example/signin/link/abc', minutes: 10, language: 'fr' }, 'Magnetic');

        // Assert
        expect(invite.subject).toBe('Ana hat dich zu Acme auf Magnetic eingeladen');
        expect(invite.text).toContain('als Mitglied beizutreten');
        expect(invite.text).toContain('bis 23. November 2026');
        expect(invite.html).toContain('<strong>Acme</strong>');
        expect(signIn.subject).toBe('Se connecter à Magnetic');
        expect(signIn.text).toContain('pendant 10 minutes');
    });
});

describe('Invites emailed by the server', () => {
    let test: TestDatabase;
    let magnetic: TestEdge;
    let alice: string;
    let aliceId: string;
    const delivery = memoryDelivery();
    let failing = false;
    // Sends through the memory delivery, or fails while failing is on, as a refused SES send would
    const switchable = new ServerMail({
        delivery: {
            send: async (message) => {
                if (failing) throw new Error('MessageRejected: Email address is not verified');
                await delivery.send(message);
            }
        },
        from: 'noreply@magnetic.test',
        service: 'Magnetic'
    });
    const signInsSent = () => delivery.sent.filter((message) => message.text.includes('/signin/link/'));

    const send = (path: string, body: unknown): Promise<Response> =>
        fetch(`${magnetic.origin}${path}`, { method: 'POST', redirect: 'manual', headers: { Cookie: alice, Origin: magnetic.origin, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });

    beforeAll(async () => {
        test = await edgeTestDatabase();
        magnetic = await startTestEdge({ systemSeed: TEST_SYSTEM_SEED, database: test.db, host: '127.0.0.1', port: 0, report: silent, devUsers: ['alice'], starter: 'none', browser: noClient, mailer: switchable });
        const signedIn = await fetch(`${magnetic.origin}/signin/dev`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'user=alice', redirect: 'manual' });
        alice = (signedIn.headers.get('set-cookie') ?? '').split(';')[0] as string;
        aliceId = (await magnetic.sessions.find(alice.split('=')[1] as string))?.userId as string;
    });

    afterAll(async () => {
        await magnetic.stop();
        await test.drop();
    });

    it('should email an invite, and still give its link when the email fails', async () => {
        // Arrange
        const org = (await (await send('/orgs', { name: 'Acme', slug: 'acme' })).json()) as { id: string };

        // Act
        const mailed = (await (await send(`/orgs/${org.id}/invites`, { email: 'Ada@Example.com', role: 'builder' })).json()) as { link: string; mailed: boolean };
        failing = true;
        const unmailed = await send(`/orgs/${org.id}/invites`, { email: 'bob@example.com', role: 'member' });
        const unmailedBody = (await unmailed.json()) as { link: string; mailed: boolean };
        failing = false;

        // Assert
        expect(mailed.mailed).toBe(true);
        expect(delivery.sent).toEqual([expect.objectContaining({ from: 'noreply@magnetic.test', to: ['ada@example.com'], text: expect.stringContaining(mailed.link) })]);
        expect(unmailed.status).toBe(201);
        expect(unmailedBody).toMatchObject({ mailed: false, link: expect.stringContaining('/invites/') });
        expect(delivery.sent).toHaveLength(1);
    });

    it('should mail a sign-in link only to an account with the address verified, say the same either way, and mail at most three in ten minutes', async () => {
        // Arrange
        await editAccount(magnetic, aliceId, { email: 'alice@example.com', emailVerified: true });
        const ask = (email: string): Promise<Response> => fetch(`${magnetic.origin}/signin/sso?email=${encodeURIComponent(email)}`, { redirect: 'manual' });

        // Act
        const known = await ask('Alice@Example.com');
        const knownPage = await known.text();
        const unknown = await ask('nobody@example.com');
        const unknownPage = await unknown.text();
        const invalid = await ask('not-an-address');
        const link = /https?:\/\/\S+\/signin\/link\/[A-Za-z0-9_-]{43}/.exec(signInsSent()[0]?.text ?? '')?.[0] as string;
        const token = link.split('/').at(-1) as string;
        const confirm = await fetch(link, { redirect: 'manual' });
        const used = await fetch(`${magnetic.origin}/signin/link`, { method: 'POST', redirect: 'manual', headers: { Origin: magnetic.origin, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token }).toString() });
        const session = (used.headers.get('set-cookie') ?? '').split(';')[0] as string;
        for (let i = 0; i < 4; i++) await (await ask('alice@example.com')).text();

        // Assert
        expect(known.status).toBe(200);
        expect(knownPage).toContain('If an account uses Alice@Example.com, we sent it a link to sign in.');
        expect(unknown.status).toBe(200);
        expect(unknownPage).toContain('If an account uses nobody@example.com, we sent it a link to sign in.');
        expect(invalid.status).toBe(400);
        expect(link).toMatch(/\/signin\/link\/[A-Za-z0-9_-]{43}$/);
        expect(signInsSent()[0]?.to).toEqual(['alice@example.com']);
        expect(confirm.status).toBe(200);
        expect(used.status).toBe(303);
        expect((await magnetic.sessions.find(session.split('=')[1] as string))?.userId).toBe(aliceId);
        expect(signInsSent()).toHaveLength(3);
    });
});

describe("The server's own orgs", () => {
    let test: TestDatabase;

    beforeAll(async () => {
        test = await edgeTestDatabase();
    });

    afterAll(async () => {
        await test.drop();
    });

    it('should make the company org with its budget, and invite and email each admin once as an owner', async () => {
        // Arrange
        const delivery = memoryDelivery();
        const mailer = new ServerMail({ delivery, from: 'noreply@magnetic.test', service: 'Magnetic' });
        const serverOrgs = [{ slug: 'acme', pages: true as const, monthlyBudget: 50 }];
        const record = memoryObjectStore();
        const start = (): Promise<TestEdge> => startTestEdge({ record, systemSeed: TEST_SYSTEM_SEED, database: test.db, host: '127.0.0.1', port: 0, report: silent, starter: 'none', browser: noClient, mailer, admins: ['owner@example.com'], serverOrgs });

        // Act: two starts, as after a deploy
        const first = await start();
        await first.stop();
        const second = await start();
        const acme = await second.orgs.bySlug('acme');
        const acmePolicy = await second.policies.get(acme?.id as string);
        const invites = Object.values(collection(await second.records.read(acme?.id as string), 'invites'));
        await second.stop();

        // Assert
        expect(acme?.name).toBe('acme');
        expect(acmePolicy).toMatchObject({ monthlyBudget: 50 });
        expect(delivery.sent.map((message) => message.to)).toEqual([['owner@example.com']]);
        expect(delivery.sent[0]?.text).toMatch(/Magnetic[\s\S]*acme/);
        expect(delivery.sent[0]?.text).toMatch(/\/invites\/[A-Za-z0-9_-]{43}\s/);
        expect(invites.map((invite) => invite['createdBy'] ?? null)).toEqual([null]);
    });
});
