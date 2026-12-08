import { homeOfPage } from '@punyts/statenet/edge';
import { txInstances } from '../testing/txInstances.js';
import { randomUUID } from 'node:crypto';
import type { PreviewBrowser } from '@punyts/statenet/stateui';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { TestDatabase } from '@punyts/statenet-pg/testing';
import { edgeTestDatabase } from '../testing/testDb.js';
import { startPgEdge } from '../backend.js';
import type { RunningPgEdge } from '../backend.js';
import { TEST_SYSTEM_SEED } from '../testing/product.js';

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

type PageData = Record<string, Record<string, unknown>>;

/** What a page's app is sent with: its data by state path */
const dataOf = (html: string): PageData => JSON.parse(/<script type="application\/json" id="page-app-data">(.*?)<\/script>/s.exec(html)?.[1] as string) as PageData;

/** The screen a page's app opens on: its document's start, home when it has none */
const startOf = (html: string): string => (JSON.parse(/<script type="application\/json" id="page-app-document">(.*?)<\/script>/s.exec(html)?.[1] as string) as { document: { start?: string } }).document.start ?? 'home';

/** The records of a list in the page data, in order */
const listOf = (data: PageData, path: string): Array<Record<string, unknown>> => Object.values(data[path] ?? {}) as Array<Record<string, unknown>>;

describe('The org settings pages', () => {
    let database: TestDatabase;
    let magnetic: RunningPgEdge;
    let alice: string;
    let bob: string;
    let aliceId: string;
    let bobId: string;
    let orgId: string;

    async function signIn(user: string): Promise<string> {
        const response = await fetch(`${magnetic.origin}/signin/dev`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ user }).toString(), redirect: 'manual' });
        return (response.headers.get('set-cookie') ?? '').split(';')[0] as string;
    }

    const page = (path: string, cookie?: string): Promise<Response> => fetch(`${magnetic.origin}${path}`, { redirect: 'manual', ...(cookie !== undefined && { headers: { Cookie: cookie } }) });

    /** The data of a page as the person sees it */
    const dataAt = async (path: string, cookie?: string): Promise<PageData> => dataOf(await (await page(path, cookie)).text());

    /** Posts a change as the page's app does: flat JSON fields, answered with JSON */
    const post = (path: string, cookie: string | undefined, fields: Record<string, string>): Promise<Response> =>
        fetch(`${magnetic.origin}${path}`, { method: 'POST', redirect: 'manual', headers: { ...(cookie !== undefined && { Cookie: cookie }), Origin: magnetic.origin, Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(fields) });

    /** Posts a form as a browser does without the page's app */
    const postForm = (path: string, cookie: string, fields: Record<string, string>): Promise<Response> =>
        fetch(`${magnetic.origin}${path}`, { method: 'POST', redirect: 'manual', headers: { Cookie: cookie, Origin: magnetic.origin, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() });

    /** Where a change's answer sends the page next */
    const nextOf = async (response: Response): Promise<string> => ((await response.json()) as { next: string }).next;

    /** Why a change was refused */
    const messageOf = async (response: Response): Promise<string> => ((await response.json()) as { message: string }).message;

    /** The token of an invite's link in the answer to making it */
    const inviteTokenOf = async (response: Response): Promise<string> => /\/invites\/([A-Za-z0-9_-]{43})$/.exec(((await response.json()) as { invited: { link: string } }).invited.link)?.[1] as string;

    function openSocket(appId: string, cookie: string): Promise<WebSocket | number> {
        return new Promise((resolve, reject) => {
            const ws = new WebSocket(`${magnetic.origin.replace('http', 'ws')}/apps/${appId}/sync?view=${randomUUID()}`, { headers: { Origin: magnetic.origin, Cookie: cookie } });
            ws.once('open', () => resolve(ws));
            ws.once('unexpected-response', (_request, response) => resolve(response.statusCode ?? 0));
            ws.once('error', reject);
        });
    }

    beforeAll(async () => {
        database = await edgeTestDatabase();
        magnetic = await startPgEdge({ systemSeed: TEST_SYSTEM_SEED, database: database.db, host: '127.0.0.1', port: 0, report: { info: () => undefined }, devUsers: ['alice', 'bob'], starter: 'none', browser: noBrowser });
        alice = await signIn('alice');
        bob = await signIn('bob');
        aliceId = (await magnetic.sessions.find(alice.split('=')[1]))?.userId as string;
        bobId = (await magnetic.sessions.find(bob.split('=')[1]))?.userId as string;
        await magnetic.database.query("UPDATE app_user SET email = 'bob@acme.test', email_verified = true WHERE id = $1", [bobId]);
    });

    afterAll(async () => {
        await magnetic.stop();
        await database.drop();
    });

    it('should send a visitor to sign in, and make an org from the form, refusing a bad short name', async () => {
        // Act
        const visitor = await page('/settings/orgs');
        const bad = await post('/settings/orgs', alice, { name: 'Acme', slug: 'A' });
        const badForm = await postForm('/settings/orgs', alice, { name: 'Acme', slug: 'A' });
        const badFormData = dataOf(await badForm.text());
        const made = await post('/settings/orgs', alice, { name: 'Acme & Co', slug: 'acme' });
        const next = await nextOf(made);
        orgId = next.split('/').at(-1) as string;
        const list = await dataAt('/settings/orgs', alice);
        const org = await page(`/settings/orgs/${orgId}`, alice);
        const html = await org.text();
        const data = dataOf(html);

        // Assert
        expect(visitor.status).toBe(303);
        expect(visitor.headers.get('location')).toBe('/signin?next=%2Fsettings%2Forgs');
        expect(bad.status).toBe(400);
        expect(await messageOf(bad)).toContain('A slug is 2 to 63');
        expect(badForm.status).toBe(400);
        expect(badFormData['$.data.orgs']?.['error']).toContain('A slug is 2 to 63');
        expect(made.status).toBe(200);
        expect(next).toMatch(/^\/settings\/orgs\/[0-9a-f-]{36}$/);
        expect(list['$.data.orgList']?.[orgId]).toMatchObject({ name: 'Acme & Co', href: `/settings/orgs/${orgId}` });
        expect(org.status).toBe(200);
        expect(org.headers.get('content-security-policy')).toContain("default-src 'none'");
        expect(startOf(html)).toBe('owner');
        expect(data['$.data.org']).toMatchObject({ title: 'Acme & Co', under: 'You are an owner here.', section: 'people', noInvited: true, noScimToken: true });
        expect(listOf(data, '$.data.inviteRoles').map((option) => option['id'])).toEqual(['owner', 'admin', 'builder', 'member']);
        expect(listOf(data, '$.data.audit').map((event) => event['what'])).toContain('org.created');
    });

    it('should make an invite link shown once, and let an admin change a role and see it saved', async () => {
        // Act
        const invited = await post(`/settings/orgs/${orgId}`, alice, { do: 'invite', email: 'Bob@Acme.test', role: 'member' });
        const answer = ((await invited.json()) as { invited: { line: string; link: string } }).invited;
        const token = /\/invites\/([A-Za-z0-9_-]{43})$/.exec(answer.link)?.[1] as string;
        const visitor = await page(`/invites/${token}`);
        const visitorData = dataOf(await visitor.text());
        const offered = await page(`/invites/${token}`, bob);
        const offeredData = dataOf(await offered.text());
        const accepted = await post(`/invites/${token}`, bob, {});
        const acceptedCookie = accepted.headers.get('set-cookie');
        const acceptedNext = await nextOf(accepted);
        const used = await page(`/invites/${token}`, bob);
        const promoted = await post(`/settings/orgs/${orgId}`, alice, { do: 'role', userId: bobId, role: 'builder' });
        const promotedNext = await nextOf(promoted);
        const saved = await dataAt(promotedNext, alice);

        // Assert
        expect(invited.status).toBe(200);
        expect(answer.line).toContain('Send this link to bob@acme.test');
        expect(answer.link).toBe(`${magnetic.origin}/invites/${token}`);
        expect(visitor.status).toBe(200);
        expect(visitorData['$.data.invite']).toMatchObject({ gone: false, signedIn: false });
        expect(offered.status).toBe(200);
        expect(offeredData['$.data.invite']).toMatchObject({ title: 'Join Acme & Co', from: 'From alice.', signedIn: true });
        expect(offeredData['$.data.invite']?.['under']).toContain('as a member, with the email bob@acme.test');
        expect(accepted.status).toBe(200);
        expect(acceptedNext).toBe(`/settings/orgs/${orgId}`);
        expect(acceptedCookie).toBeNull();
        expect(used.status).toBe(404);
        expect(promoted.status).toBe(200);
        expect(promotedNext).toBe(`/settings/orgs/${orgId}?done=people`);
        expect(saved['$.data.org']).toMatchObject({ notice: 'Saved.', noNotice: false, section: 'people' });
        expect(await magnetic.orgs.role(orgId, bobId)).toBe('builder');
    });

    it('should let someone with no account join from the invite link: it confirms the address, makes the account and signs them in', async () => {
        // Arrange
        const token = await inviteTokenOf(await post(`/settings/orgs/${orgId}`, alice, { do: 'invite', email: 'Cleo@Acme.test', role: 'member' }));

        // Act
        const joined = await post(`/invites/${token}`, undefined, { name: 'Cleo Park' });
        const cookie = (joined.headers.get('set-cookie') ?? '').split(';')[0] as string;
        const session = await magnetic.sessions.find(cookie.split('=')[1] as string);
        const again = await page(`/invites/${token}`);

        // Assert
        expect(joined.status).toBe(200);
        expect(await nextOf(joined)).toBe(`/settings/orgs/${orgId}`);
        expect(session).toBeDefined();
        const user = (await magnetic.database.query<{ name: string; email: string; email_verified: boolean }>('SELECT name, email, email_verified FROM app_user WHERE id = $1', [session?.userId])).rows[0];
        expect(user).toEqual({ name: 'Cleo Park', email: 'cleo@acme.test', email_verified: true });
        expect(await magnetic.orgs.role(orgId, session?.userId as string)).toBe('member');
        expect(again.status).toBe(404);
    });

    it('should let a builder make an app in the org and bring in one of their own, each opening in the editor', async () => {
        // Arrange
        const own = await fetch(`${magnetic.origin}/new`, { method: 'POST', headers: { Cookie: bob, Origin: magnetic.origin, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'name=diary' });
        const ownId = ((await own.json()) as { id: string }).id;
        const offered = await dataAt(`/settings/orgs/${orgId}`, bob);

        // Act
        const made = await post(`/settings/orgs/${orgId}`, bob, { do: 'makeApp', name: 'Field Notes' });
        const moved = await post(`/settings/orgs/${orgId}`, bob, { do: 'moveIn', appId: ownId });
        const bad = await post(`/settings/orgs/${orgId}`, bob, { do: 'makeApp', name: '123' });

        // Assert
        expect(offered['$.data.org']).toMatchObject({ notBuilder: false, noOwnApps: false });
        expect(listOf(offered, '$.data.ownApps')).toContainEqual({ id: ownId, name: 'diary' });
        expect(made.status).toBe(200);
        expect(await nextOf(made)).toMatch(/^\/edit\/[0-9a-f-]{36}$/);
        expect(moved.status).toBe(200);
        expect(await nextOf(moved)).toBe(`/edit/${ownId}`);
        expect(await (await magnetic.workspaces.get(bobId)).instanceViews.find(ownId)).toBeUndefined();
        expect((await (await page(`/edit/${ownId}`, bob)).status)).toBe(200);
        expect(bad.status).toBe(400);
        expect(await messageOf(bad)).toContain('Give the app a name that starts with a letter.');
    });

    it("should list a builder's org apps on Your apps with the org's name, and let them open one to the whole org from Share", async () => {
        // Arrange
        const made = await post(`/settings/orgs/${orgId}`, bob, { do: 'makeApp', name: 'Team Board' });
        const appId = (await nextOf(made)).split('/').at(-1) as string;
        const own = await fetch(`${magnetic.origin}/new`, { method: 'POST', headers: { Cookie: bob, Origin: magnetic.origin, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'name=sketches' });
        const ownId = ((await own.json()) as { id: string }).id;
        const share = async (id: string): Promise<{ org: { open: boolean } | null }> => (await (await page(`/edit/${id}/share`, bob)).json()) as { org: { open: boolean } | null };
        const open = (id: string, value: boolean): Promise<Response> =>
            fetch(`${magnetic.origin}/edit/${id}/share/org`, { method: 'POST', redirect: 'manual', headers: { Cookie: bob, Origin: magnetic.origin, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ open: value }) });
        const before = await share(appId);

        // Act
        const home = homeOfPage(await (await page('/', bob)).text()).apps;
        const opened = await open(appId, true);
        const after = await share(appId);
        const personal = await open(ownId, true);

        // Assert
        expect(home.find((card) => card.id === appId)).toMatchObject({ name: 'team-board', own: true, note: expect.stringMatching(/^Acme & Co · /) });
        expect(before.org).toEqual({ open: false });
        expect(opened.status).toBe(200);
        expect(after.org).toEqual({ open: true });
        expect((await share(ownId)).org).toBeNull();
        expect(personal.status).toBe(400);
    });

    it("should show a builder the org without its admin parts, and refuse an admin's change with the reason", async () => {
        // Act
        const bobHtml = await (await page(`/settings/orgs/${orgId}`, bob)).text();
        const bobData = dataOf(bobHtml);
        const refused = await post(`/settings/orgs/${orgId}`, bob, { do: 'role', userId: aliceId, role: 'member' });
        const refusedForm = await postForm(`/settings/orgs/${orgId}`, bob, { do: 'role', userId: aliceId, role: 'member' });
        const stranger = await page(`/settings/orgs/${randomUUID()}`, bob);

        // Assert
        expect(startOf(bobHtml)).toBe('home');
        expect(bobData['$.data.org']).toMatchObject({ under: 'You are a builder here.', notBuilder: false, noRoleForm: true });
        expect(bobData['$.data.audit']).toBeUndefined();
        expect(bobData['$.data.domains']).toBeUndefined();
        expect(refused.status).toBe(403);
        expect(await messageOf(refused)).toBe('Your role in the org does not allow this.');
        expect(refusedForm.status).toBe(403);
        expect(dataOf(await refusedForm.text())['$.data.org']).toMatchObject({ error: 'Your role in the org does not allow this.', noError: false });
        expect(stranger.status).toBe(404);
    });

    it('should give an app to a group, and close the view of someone taken out of the group', async () => {
        // Arrange
        await magnetic.database.query("UPDATE org_member SET role = 'member' WHERE org_id = $1 AND user_id = $2", [orgId, bobId]);
        const made = await fetch(`${magnetic.origin}/orgs/${orgId}/apps`, { method: 'POST', headers: { Cookie: alice, Origin: magnetic.origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Stock' }) });
        const appId = ((await made.json()) as { id: string }).id;
        await post(`/settings/orgs/${orgId}`, alice, { do: 'makeGroup', name: 'Warehouse' });
        const groupId = (await magnetic.orgs.groups(aliceId, orgId)).find((group) => group.name === 'Warehouse')?.id as string;
        await post(`/settings/orgs/${orgId}`, alice, { do: 'group', groupId, userId: bobId });
        const given = await post(`/settings/orgs/${orgId}`, alice, { do: 'access', appId, principal: `group:${groupId}`, permission: 'use' });

        // Act
        const socket = await openSocket(appId, bob);
        const closed = new Promise<number>((resolve) => (socket as WebSocket).once('close', (code) => resolve(code)));
        const aliceSees = await dataAt(`/settings/orgs/${orgId}`, alice);
        const ungrouped = await post(`/settings/orgs/${orgId}`, alice, { do: 'ungroup', groupId, userId: bobId });

        // Assert
        expect(given.status).toBe(200);
        expect(await nextOf(given)).toBe(`/settings/orgs/${orgId}?done=apps`);
        expect(typeof socket).not.toBe('number');
        expect(aliceSees['$.data.apps']?.[appId]).toMatchObject({ access: 'Group: Warehouse: Use', noManage: false });
        expect(ungrouped.status).toBe(200);
        expect(await closed).toBe(1008);
        expect(await openSocket(appId, bob)).toBe(404);
    });

    it("should list who uses an app, and show an admin a member's state read only, audited", async () => {
        // Arrange
        const made = await fetch(`${magnetic.origin}/orgs/${orgId}/apps`, { method: 'POST', headers: { Cookie: alice, Origin: magnetic.origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Expenses' }) });
        const appId = ((await made.json()) as { id: string }).id;
        await post(`/settings/orgs/${orgId}`, alice, { do: 'open', appId, open: 'true' });
        const workspaceId = (await magnetic.orgs.get(orgId))?.workspaceId as string;
        await magnetic.database.transaction(
            async (tx) => {
                await txInstances(tx, workspaceId, bobId, magnetic.owners).write(appId, {}, { route: { screen: 'claim' } } as never);
            },
            { workspaceIds: [workspaceId] }
        );

        // Act
        const orgData = await dataAt(`/settings/orgs/${orgId}`, alice);
        const support = await page(`/settings/orgs/${orgId}/apps/${appId}/instances/${bobId}`, alice);
        const supportData = dataOf(await support.text());
        const byBob = await page(`/settings/orgs/${orgId}/apps/${appId}/instances/${bobId}`, bob);

        // Assert
        expect((orgData['$.data.apps']?.[appId] as { access: string }).access).toContain('Every member may use it.');
        expect(orgData['$.data.apps']?.[appId]).toMatchObject({ openNext: 'false' });
        expect(orgData['$.data.appUsers']?.[`${appId}-${bobId}`]).toMatchObject({ href: `/settings/orgs/${orgId}/apps/${appId}/instances/${bobId}`, noLink: false });
        expect(support.status).toBe(200);
        expect(supportData['$.data.support']).toMatchObject({ title: 'bob in expenses', backHref: `/settings/orgs/${orgId}` });
        expect(JSON.parse(supportData['$.data.support']?.['instance'] as string)).toMatchObject({ route: { screen: 'claim' } });
        expect(byBob.status).toBe(403);
        expect((await magnetic.orgs.auditLog(aliceId, orgId)).some((event) => event['action'] === 'instance.support_view')).toBe(true);
    });

    it("should show admins the org's policies, domains, sign-in and spend, change them from the page, and keep sign-in rules to owners", async () => {
        // Arrange
        await magnetic.database.query("UPDATE org_member SET role = 'admin' WHERE org_id = $1 AND user_id = $2", [orgId, bobId]);
        await magnetic.policies.set(aliceId, orgId, { requireSso: true });

        // Act
        const ownerHtml = await (await page(`/settings/orgs/${orgId}`, alice)).text();
        const ownerPage = dataOf(ownerHtml);
        const adminHtml = await (await page(`/settings/orgs/${orgId}`, bob)).text();
        const adminPage = dataOf(adminHtml);
        const byAdmin = await post(`/settings/orgs/${orgId}`, bob, { do: 'policy', externalLinks: 'true', personalWorkspaces: 'true', agentModels: 'claude-haiku-5-5', retentionDays: '90', monthlyBudget: '' });
        const domain = await post(`/settings/orgs/${orgId}`, alice, { do: 'addDomain', domain: 'acme.test' });
        const domainByAdmin = await post(`/settings/orgs/${orgId}`, bob, { do: 'addDomain', domain: 'other.test' });
        const notThere = await post(`/settings/orgs/${orgId}`, alice, { do: 'verifyDomain', domain: 'acme.test' });
        const noKey = await post(`/settings/orgs/${orgId}`, alice, { do: 'sso', issuer: 'https://login.acme.test', clientId: 'magnetic', clientSecret: 'secret', enabled: 'true' });
        const after = await dataAt(`/settings/orgs/${orgId}`, alice);

        // Assert
        expect(startOf(ownerHtml)).toBe('owner');
        expect(startOf(adminHtml)).toBe('admin');
        // This server has no secret key: no SSO to set up
        expect(ownerPage['$.data.org']).toMatchObject({ noSso: true, hasSso: false, ownerSso: '1', requireSso: true });
        expect(adminPage['$.data.org']).toMatchObject({ ownerSso: '', requireSso: true, spendLine: '$0.00 spent; no org budget.' });
        expect(adminPage['$.data.spend']).toEqual({});
        // On until an admin unticks it: the admin's change below leaves it off
        expect(ownerPage['$.data.org']?.['connections']).toBe(true);
        // Each model is a choice by its name
        expect(listOf(ownerPage, '$.data.models')).toContainEqual({ id: 'claude-haiku-5-5', name: 'claude-haiku-5-5' });
        expect(byAdmin.status).toBe(200);
        expect(await nextOf(byAdmin)).toBe(`/settings/orgs/${orgId}?done=policies`);
        expect(await magnetic.policies.get(orgId)).toEqual({ personalWorkspaces: true, externalLinks: true, autoJoin: false, requireSso: true, grantsInOrg: false, connections: false, agentWeb: false, deviceTokens: true, agentModels: ['claude-haiku-5-5'], retentionDays: 90 });
        expect(domain.status).toBe(200);
        expect(domainByAdmin.status).toBe(403);
        expect(notThere.status).toBe(409);
        expect(noKey.status).toBe(409);
        expect(after['$.data.org']).toMatchObject({ agentModels: ['claude-haiku-5-5'], retentionDays: '90' });
        expect(listOf(after, '$.data.domains')).toEqual([expect.objectContaining({ domain: 'acme.test', verified: false, record: expect.stringContaining('_magnetic-challenge.acme.test') as unknown })]);
        await magnetic.policies.set(aliceId, orgId, { requireSso: null, externalLinks: null, connections: null, agentWeb: null, agentModels: null, retentionDays: null });
        await magnetic.database.query("UPDATE org_member SET role = 'member' WHERE org_id = $1 AND user_id = $2", [orgId, bobId]);
    });

    it("should keep the agent's web tools on by default, and save the org's web switch and its sites from the policy form, refusing a bad host name", async () => {
        // Arrange
        const before = await magnetic.policies.get(orgId);
        const tooMany = Array.from({ length: 51 }, (_, index) => `site${String.fromCharCode(97 + (index % 26))}${index}.example.com`).join('\n');

        // Act
        const saved = await post(`/settings/orgs/${orgId}`, alice, { do: 'policy', personalWorkspaces: 'true', connections: 'true', agentWeb: 'true', agentWebDomains: 'Docs.Example.com\nwiki.example.org, docs.example.com', retentionDays: '', monthlyBudget: '' });
        const shown = await dataAt(`/settings/orgs/${orgId}`, alice);
        const afterSave = await magnetic.policies.get(orgId);
        const badHost = await post(`/settings/orgs/${orgId}`, alice, { do: 'policy', personalWorkspaces: 'true', agentWeb: 'true', agentWebDomains: 'https://example.com/path', retentionDays: '', monthlyBudget: '' });
        const ipHost = await post(`/settings/orgs/${orgId}`, alice, { do: 'policy', personalWorkspaces: 'true', agentWeb: 'true', agentWebDomains: '10.0.0.1', retentionDays: '', monthlyBudget: '' });
        const overCap = await post(`/settings/orgs/${orgId}`, alice, { do: 'policy', personalWorkspaces: 'true', agentWeb: 'true', agentWebDomains: tooMany, retentionDays: '', monthlyBudget: '' });
        const off = await post(`/settings/orgs/${orgId}`, alice, { do: 'policy', personalWorkspaces: 'true', connections: 'true', agentWeb: 'false', agentWebDomains: '', retentionDays: '', monthlyBudget: '' });
        const afterOff = await magnetic.policies.get(orgId);

        // Assert
        expect(before.agentWeb).toBe(true);
        expect(before.agentWebDomains).toBeUndefined();
        expect(saved.status).toBe(200);
        expect(afterSave).toMatchObject({ agentWeb: true, agentWebDomains: ['docs.example.com', 'wiki.example.org'] });
        expect(shown['$.data.org']).toMatchObject({ agentWeb: true, agentWebDomains: 'docs.example.com\nwiki.example.org' });
        expect(badHost.status).toBe(400);
        expect(await messageOf(badHost)).toContain('List 1 to 50 different host names');
        expect(ipHost.status).toBe(400);
        expect(overCap.status).toBe(400);
        expect(off.status).toBe(200);
        expect(afterOff.agentWeb).toBe(false);
        expect(afterOff.agentWebDomains).toBeUndefined();
        await magnetic.policies.set(aliceId, orgId, { agentWeb: null });
    });

    it("should take an internationalised site in its ASCII form, and keep the org's web tools narrowed or off when a stored site is not a host name", async () => {
        // Arrange
        const write = (domains: unknown[]): Promise<unknown> =>
            magnetic.database.query(
                `INSERT INTO org_policy (org_id, policy, updated_at) VALUES ($1, $2, now()) ON CONFLICT (org_id) DO UPDATE SET policy = EXCLUDED.policy, updated_at = now()`,
                [orgId, JSON.stringify({ agentWebDomains: domains })]
            );

        // Act
        const idn = await post(`/settings/orgs/${orgId}`, alice, { do: 'policy', personalWorkspaces: 'true', connections: 'true', agentWeb: 'true', agentWebDomains: 'пример.рф\nxn--80ak6aa92e.xn--p1ai', retentionDays: '', monthlyBudget: '' });
        const afterIdn = await magnetic.policies.get(orgId);
        await write(['docs.example.com', 'Bad Entry!']);
        const partly = await magnetic.policies.get(orgId);
        await write(['https://example.com/path', 10]);
        const none = await magnetic.policies.get(orgId);

        // Assert
        expect(idn.status).toBe(200);
        expect(afterIdn.agentWebDomains).toEqual(['xn--e1afmkfd.xn--p1ai', 'xn--80ak6aa92e.xn--p1ai']);
        expect(partly).toMatchObject({ agentWeb: true, agentWebDomains: ['docs.example.com'] });
        expect(none.agentWeb).toBe(false);
        expect(none.agentWebDomains).toBeUndefined();
        await magnetic.database.query('DELETE FROM org_policy WHERE org_id = $1', [orgId]);
    });

    it('should let a member leave the org from its page', async () => {
        // Act
        const left = await post(`/settings/orgs/${orgId}`, bob, { do: 'leave' });

        // Assert
        expect(left.status).toBe(200);
        expect(await nextOf(left)).toBe('/settings/orgs');
        expect(await magnetic.orgs.role(orgId, bobId)).toBeUndefined();
    });
});
