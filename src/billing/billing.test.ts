import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PreviewBrowser } from '@punyts/statenet/stateui';
import type { TestDatabase } from '@punyts/statenet-pg/testing';
import { edgeTestDatabase } from '../testing/testDb.js';
import { stripeSignatureOf, Stripe } from '@punyts/statenet/edge';
import { startPgEdge } from '../backend.js';
import type { RunningPgEdge } from '../backend.js';
import { TEST_SYSTEM_SEED } from '../testing/product.js';
import { LIBRARY_OWNER_ID, PART_KEYS, partState, starterId } from '@punyts/statenet/stateui';
import { partHash } from '@punyts/stateui-app/core';
import type { JsonObject as LibraryJsonObject } from '@punyts/stateui-app/core';
import type { HttpTransport } from '@punyts/stateui-app/core';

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

const WEBHOOK_SECRET = 'whsec_unit_test';

const paidEvent = (session: string, userId: string, cents: number, currency = 'usd'): string =>
    JSON.stringify({ id: `evt_${session}`, type: 'checkout.session.completed', data: { object: { id: session, payment_status: 'paid', currency, amount_total: cents, payment_intent: `pi_${session}`, client_reference_id: userId, metadata: { user_id: userId } } } });

const refundEvent = (session: string, cents: number): string => JSON.stringify({ id: `evt_r_${session}`, type: 'charge.refunded', data: { object: { id: `ch_${session}`, currency: 'usd', payment_intent: `pi_${session}`, amount_refunded: cents } } });

describe('Stripe events', () => {
    const stripe = new Stripe({ secretKey: 'sk_test_unit', webhookSecret: WEBHOOK_SECRET });
    const NOW = new Date('2026-11-16T10:00:00Z');

    it('should read a paid checkout and a refund once their signature holds', () => {
        const body = paidEvent('cs_1', 'u1', 2500);
        expect(stripe.event(body, stripeSignatureOf(body, WEBHOOK_SECRET, NOW), NOW)).toEqual({ kind: 'paid', session: 'cs_1', userId: 'u1', dollars: 25, paymentIntent: 'pi_cs_1' });
        const refund = refundEvent('cs_1', 1000);
        expect(stripe.event(refund, stripeSignatureOf(refund, WEBHOOK_SECRET, NOW), NOW)).toEqual({ kind: 'refunded', paymentIntent: 'pi_cs_1', dollars: 10 });
    });

    it('should refuse an unsigned, wrongly signed, changed or old event, and ignore another currency', () => {
        const body = paidEvent('cs_2', 'u1', 1000);
        expect(() => stripe.event(body, undefined, NOW)).toThrow('not signed');
        expect(() => stripe.event(body, stripeSignatureOf(body, 'whsec_other', NOW), NOW)).toThrow('does not match');
        expect(() => stripe.event(body.replace('1000', '100000'), stripeSignatureOf(body, WEBHOOK_SECRET, NOW), NOW)).toThrow('does not match');
        expect(() => stripe.event(body, stripeSignatureOf(body, WEBHOOK_SECRET, new Date(NOW.getTime() - 10 * 60_000)), NOW)).toThrow('too old');
        const euros = paidEvent('cs_3', 'u1', 1000, 'eur');
        expect(stripe.event(euros, stripeSignatureOf(euros, WEBHOOK_SECRET, NOW), NOW)).toEqual({ kind: 'ignored', type: 'checkout.session.completed' });
    });
});

describe("Buying agent use for one's own apps", () => {
    let test: TestDatabase;
    let magnetic: RunningPgEdge;
    let alice: { id: string; cookie: string };
    const asked: URLSearchParams[] = [];

    const fakeStripe: HttpTransport = {
        send: async (call) => {
            asked.push(new URLSearchParams(String(call.body ?? '')));
            return { status: 200, contentType: 'application/json', headers: {}, body: JSON.stringify({ id: `cs_test_${asked.length}`, url: `https://checkout.stripe.com/c/pay/cs_test_${asked.length}` }) };
        }
    };

    /** What the Agent use app is given: its data by state path */
    const page = async (query = ''): Promise<Record<string, Record<string, Record<string, unknown>>>> => {
        const html = await (await fetch(`${magnetic.origin}/settings/billing${query}`, { headers: { cookie: alice.cookie } })).text();
        return JSON.parse(/<script type="application\/json" id="page-app-data">(.*?)<\/script>/s.exec(html)?.[1] as string) as Record<string, Record<string, Record<string, unknown>>>;
    };
    const buy = (amount: string, site = 'same-origin'): Promise<Response> =>
        fetch(`${magnetic.origin}/settings/billing/pay?amount=${amount}`, { redirect: 'manual', headers: { cookie: alice.cookie, 'Sec-Fetch-Site': site } });
    const deliver = (body: string, secret = WEBHOOK_SECRET): Promise<Response> =>
        fetch(`${magnetic.origin}/billing/stripe`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Stripe-Signature': stripeSignatureOf(body, secret) }, body });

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
            agent: { budgets: { dailyPerUser: 1, monthly: 100 } },
            payments: { stripe: { secretKey: 'sk_test_unit', webhookSecret: WEBHOOK_SECRET, transport: fakeStripe } }
        });
        // the amounts to buy are a setting
        await magnetic.settings.save({ ...magnetic.settings.record, topUps: '10, 25' });
        const signedIn = await fetch(`${magnetic.origin}/signin/dev`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'user=alice', redirect: 'manual' });
        const cookie = (signedIn.headers.get('set-cookie') ?? '').split(';')[0] as string;
        alice = { cookie, id: (await magnetic.sessions.find(cookie.split('=')[1] as string))?.userId as string };
    }, 60_000);

    afterAll(async () => {
        await magnetic.stop();
        await test.drop();
    });

    it('should show nothing left to use and the amounts to add, each leaving for its checkout page', async () => {
        // Act
        const data = await page();

        // Assert
        expect(data['$.data.billing']).toMatchObject({ added: '$0.00', left: '$0.00', canAdd: true, notice: '', error: '' });
        expect(Object.values(data['$.data.topUps'] ?? {})).toEqual([
            { id: 'r0', label: 'Add $10.00', href: '/settings/billing/pay?amount=10' },
            { id: 'r1', label: 'Add $25.00', href: '/settings/billing/pay?amount=25' }
        ]);
        expect(data['$.data.payments']).toEqual({});
    });

    it('should start a checkout for an amount on offer, with the person on it, and refuse any other amount', async () => {
        // Act
        const started = await buy('10');

        // Assert
        expect(started.status).toBe(303);
        expect(started.headers.get('location')).toBe('https://checkout.stripe.com/c/pay/cs_test_1');
        const form = asked[0] as URLSearchParams;
        expect(form.get('mode')).toBe('payment');
        expect(form.get('line_items[0][price_data][currency]')).toBe('usd');
        expect(form.get('line_items[0][price_data][unit_amount]')).toBe('1000');
        expect(form.get('metadata[user_id]')).toBe(alice.id);
        expect(form.get('success_url')).toBe(`${magnetic.origin}/settings/billing?paid={CHECKOUT_SESSION_ID}`);
        const odd = await buy('7');
        expect(odd.headers.get('location')).toBe('/settings/billing?error=badAmount');
        expect((await page('?error=badAmount'))['$.data.billing']?.['error']).toBe('Choose one of the amounts offered.');
        // another site's link starts no checkout
        expect((await buy('10', 'cross-site')).headers.get('location')).toBe('/settings/billing?error=badAmount');
        expect(asked).toHaveLength(1);
    });

    it('should refuse the agent in her own apps until she adds some, then add a paid checkout once, however often the news comes', async () => {
        // Arrange: alice has added nothing
        expect(await magnetic.budgets.check(alice.id, alice.id)).toBe('The agent in your own apps runs on agent use you add, and you have none. Add some under Agent use on Your apps. Everything else still works: your apps, editing by hand and sharing.');
        expect((await page('?paid=cs_test_1'))['$.data.billing']).toMatchObject({ notice: expect.stringContaining('Your payment is being confirmed'), pending: '/settings/billing?paid=cs_test_1' });

        // Act
        const body = paidEvent('cs_test_1', alice.id, 1000);
        expect((await deliver(body)).status).toBe(200);
        expect((await deliver(body)).status).toBe(200);

        // Assert: $10 added once; her own use is not held to the daily limit
        expect((await magnetic.budgets.spent(alice.id)).credit).toBe(10);
        await magnetic.budgets.charge(alice.id, 0.5, { workspaceId: alice.id });
        const org = await magnetic.orgs.create(alice.id, { name: 'Billing Org', slug: 'billing-org' });
        await magnetic.budgets.charge(alice.id, 1, { workspaceId: org.workspaceId });
        expect(await magnetic.budgets.check(alice.id, alice.id)).toBeUndefined();
        const data = await page('?paid=cs_test_1');
        expect(data['$.data.billing']).toMatchObject({ notice: '$10.00 of agent use is added. Thank you.', left: '$9.50', pending: '' });
        expect(Object.values(data['$.data.payments'] ?? {})).toContainEqual(expect.objectContaining({ what: 'Payment', amount: '$10.00' }));
    });

    it('should add nothing for a forged event or one for no one', async () => {
        expect((await deliver(paidEvent('cs_forged', alice.id, 100000), 'whsec_forged')).status).toBe(400);
        expect((await deliver(paidEvent('cs_nobody', '00000000-0000-4000-8000-000000000999', 1000))).status).toBe(200);
        expect((await magnetic.budgets.spent(alice.id)).credit).toBe(10);
    });

    it('should take a refund off, and refuse the agent once what was added is spent', async () => {
        // Act
        expect((await deliver(refundEvent('cs_test_1', 400))).status).toBe(200);
        expect((await deliver(refundEvent('cs_test_1', 1000))).status).toBe(200);

        // Assert: the refunded total, not the sum of the news
        expect((await magnetic.budgets.spent(alice.id)).credit).toBe(0);
        expect(Object.values((await page())['$.data.payments'] ?? {})).toContainEqual(expect.objectContaining({ what: 'Refund', amount: '−$10.00' }));
        expect(await magnetic.budgets.check(alice.id, alice.id)).toContain('you have none');
    });
});

describe('Buying and leasing a pack', () => {
    let test: TestDatabase;
    let magnetic: RunningPgEdge;
    let alice: { id: string; cookie: string };
    const asked: URLSearchParams[] = [];
    const PERSON = { summary: 'A person', purposes: ['keep the people an owner deals with'], fields: { name: { type: 'string' } } };
    const SOLD = { title: 'People, sold', summary: 'The people an owner deals with', sources: ['Ours'], parts: { models: ['common.shop.person'] }, terms: { licence: 'sale', price: { amount: 900, currency: 'EUR' } } };
    const LEASED = { title: 'People, leased', summary: 'The people an owner deals with', sources: ['Ours'], parts: { models: ['common.shop.person'] }, terms: { licence: 'lease', price: { amount: 300, currency: 'USD', period: 'year' } } };

    const fakeStripe: HttpTransport = {
        send: async (call) => {
            asked.push(new URLSearchParams(String(call.body ?? '')));
            return { status: 200, contentType: 'application/json', headers: {}, body: JSON.stringify({ id: `cs_pack_${asked.length}`, url: `https://checkout.stripe.com/c/pay/cs_pack_${asked.length}` }) };
        }
    };
    const released = (kind: 'models' | 'bundles', name: string, body: Record<string, unknown>) => ({
        path: `${PART_KEYS[kind]}/${name}`,
        state: partState({ id: starterId(`${kind}/${name}`), kind, createdAt: '2026-12-01T00:00:00.000Z' }, { ...body, '@version': { version: '1.0.0', hash: partHash(kind, body as LibraryJsonObject) } }) as never
    });
    const packPage = async (): Promise<Record<string, Record<string, unknown>>> => {
        const html = await (await fetch(`${magnetic.origin}/settings/billing`, { headers: { cookie: alice.cookie } })).text();
        return JSON.parse(/<script type="application\/json" id="page-app-data">(.*?)<\/script>/s.exec(html)?.[1] as string) as Record<string, Record<string, unknown>>;
    };
    const buy = (pack: string, site = 'same-origin'): Promise<Response> => fetch(`${magnetic.origin}/library/buy?pack=${pack}`, { redirect: 'manual', headers: { cookie: alice.cookie, 'Sec-Fetch-Site': site } });
    const deliver = (body: string): Promise<Response> => fetch(`${magnetic.origin}/billing/stripe`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Stripe-Signature': stripeSignatureOf(body, WEBHOOK_SECRET) }, body });
    const completed = (form: URLSearchParams, session: string, subscription?: string): string =>
        JSON.stringify({ id: `evt_${session}`, type: 'checkout.session.completed', data: { object: { id: session, payment_status: 'paid', currency: form.get('line_items[0][price_data][currency]'), amount_total: Number(form.get('line_items[0][price_data][unit_amount]')), payment_intent: `pi_${session}`, ...(subscription !== undefined && { subscription }), metadata: { owner: form.get('metadata[owner]'), pack: form.get('metadata[pack]'), licence: form.get('metadata[licence]'), user_id: form.get('metadata[user_id]') } } } });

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
            payments: { stripe: { secretKey: 'sk_test_unit', webhookSecret: WEBHOOK_SECRET, transport: fakeStripe } }
        });
        const signedIn = await fetch(`${magnetic.origin}/signin/dev`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'user=alice', redirect: 'manual' });
        const cookie = (signedIn.headers.get('set-cookie') ?? '').split(';')[0] as string;
        alice = { cookie, id: (await magnetic.sessions.find(cookie.split('=')[1] as string))?.userId as string };
        // the library is a workspace of its own on the edge: its parts installed as a seed of its own
        const library = (await magnetic.workspaces.get(LIBRARY_OWNER_ID)).parts as unknown as { installSeed(load: () => Promise<never[]>, options: { update: boolean }): Promise<unknown> };
        await library.installSeed(async () => [released('bundles', 'common.shop.leased', LEASED), released('bundles', 'common.shop.sold', SOLD), released('models', 'common.shop.person', PERSON)] as never[], { update: true });
    }, 60_000);

    afterAll(async () => {
        await magnetic.stop();
        await test.drop();
    });

    it('should list the packs on offer on the Agent use page, each not held with the buy page it leaves for', async () => {
        // Act
        const data = await packPage();

        // Assert
        expect(Object.values(data['$.data.packs'] ?? {})).toEqual([
            { id: 'r0', title: 'People, leased', price: '$3.00 / year', status: 'For lease' },
            { id: 'r1', title: 'People, sold', price: '€9.00', status: 'For sale' }
        ]);
        expect(Object.values(data['$.data.packOffers'] ?? {})).toEqual([
            { id: 'r0', label: 'Lease People, leased for $3.00 a year', href: `/library/buy?pack=library.bundle.common.shop.leased&w=${alice.id}` },
            { id: 'r1', label: 'Buy People, sold for €9.00', href: `/library/buy?pack=library.bundle.common.shop.sold&w=${alice.id}` }
        ]);
    });

    it('should start a payment for a pack sold at its own price, and hold it for the workspace once paid', async () => {
        // Act
        const started = await buy('library.bundle.common.shop.sold');
        const form = asked[0] as URLSearchParams;
        expect((await deliver(completed(form, 'cs_pack_1'))).status).toBe(200);
        const again = await buy('library.bundle.common.shop.sold');

        // Assert
        expect(started.headers.get('location')).toBe('https://checkout.stripe.com/c/pay/cs_pack_1');
        expect([form.get('mode'), form.get('line_items[0][price_data][currency]'), form.get('line_items[0][price_data][unit_amount]'), form.get('metadata[owner]'), form.get('metadata[licence]')]).toEqual(['payment', 'eur', '900', alice.id, 'sale']);
        expect(await magnetic.stores.packLicences.held(alice.id, `${LIBRARY_OWNER_ID}/${starterId('bundles/common.shop.sold')}`)).toBe('sale');
        expect(again.headers.get('location')).toBe('/settings/billing?error=badPack');
        const data = await packPage();
        expect(Object.values(data['$.data.packs'] ?? {}).map((pack) => (pack as { status: string }).status)).toEqual(['For lease', 'Yours']);
        expect(Object.values(data['$.data.packOffers'] ?? {}).map((offer) => (offer as { label: string }).label)).toEqual(['Lease People, leased for $3.00 a year']);
    });

    it('should lease a pack by a yearly subscription, and end it when the subscription ends', async () => {
        // Arrange
        await buy('library.bundle.common.shop.leased');
        const form = asked[1] as URLSearchParams;
        const key = `${LIBRARY_OWNER_ID}/${starterId('bundles/common.shop.leased')}`;

        // Act
        await deliver(completed(form, 'cs_pack_2', 'sub_1'));
        const during = await magnetic.stores.packLicences.held(alice.id, key);
        await deliver(JSON.stringify({ id: 'evt_sub_1', type: 'customer.subscription.deleted', data: { object: { id: 'sub_1', metadata: { owner: alice.id, pack: key } } } }));

        // Assert
        expect([form.get('mode'), form.get('line_items[0][price_data][recurring][interval]'), form.get('subscription_data[metadata][pack]')]).toEqual(['subscription', 'year', key]);
        expect(during).toBe('lease');
        expect(await magnetic.stores.packLicences.held(alice.id, key)).toBeUndefined();
    });

    it('should take a refunded pack back, and keep a lease ended whose end came before its checkout', async () => {
        // Arrange
        const sold = `${LIBRARY_OWNER_ID}/${starterId('bundles/common.shop.sold')}`;
        const leased = `${LIBRARY_OWNER_ID}/${starterId('bundles/common.shop.leased')}`;
        const ended = JSON.stringify({ id: 'evt_sub_2', type: 'customer.subscription.deleted', data: { object: { id: 'sub_2', metadata: { owner: alice.id, pack: leased } } } });

        // Act
        await deliver(JSON.stringify({ id: 'evt_r_pack', type: 'charge.refunded', data: { object: { id: 'ch_pack', currency: 'eur', payment_intent: 'pi_cs_pack_1', amount_refunded: 900 } } }));
        await deliver(ended);
        await deliver(completed(asked[1] as URLSearchParams, 'cs_pack_late', 'sub_2'));

        // Assert
        expect(await magnetic.stores.packLicences.held(alice.id, sold)).toBeUndefined();
        expect(await magnetic.stores.packLicences.held(alice.id, leased)).toBeUndefined();
    });

    it('should refuse a pack that is not sold, a workspace the person does not manage and another site', async () => {
        // Act
        const answers = await Promise.all([
            buy('library.model.common.shop.person'),
            fetch(`${magnetic.origin}/library/buy?pack=library.bundle.common.shop.sold&w=00000000-0000-4000-8000-000000000999`, { redirect: 'manual', headers: { cookie: alice.cookie, 'Sec-Fetch-Site': 'same-origin' } }),
            buy('library.bundle.common.shop.leased', 'cross-site')
        ]);

        // Assert
        expect(answers.map((answer) => answer.headers.get('location'))).toEqual(['/settings/billing?error=badPack', '/settings/billing?error=badPack', '/settings/billing?error=badPack']);
        expect(asked).toHaveLength(2);
    });
});
