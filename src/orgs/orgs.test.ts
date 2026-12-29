import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createAggregate } from '@punyts/statenet';
import { readAll } from '@punyts/state-sync/authority';
import { createStatenetParts, starterId } from '@punyts/statenet/stateui';
import type { ServicesStorage, StatenetParts, UiPartRepository } from '@punyts/statenet/stateui';
import { workspaceSaves } from '@punyts/stateui-pg';
import { PgByteStore } from '@punyts/statenet-pg';
import { memoryObjectStore } from '@punyts/state-sync/authority';
import { testRecord } from '@punyts/statenet-pg/testing';
import type { TestDatabase } from '@punyts/statenet-pg/testing';
import { Chats } from '@punyts/statenet-pg/edge';
import { StateWriter } from '@punyts/statenet/node';
import { PgNamespaceWorkspaces } from '@punyts/statenet-pg';
import { pgWorkspaceStorage } from '../storage/workspace/workspaceStorage.js';
import { edgeTestDatabase } from '../testing/testDb.js';
import { NO_BROWSER, startTestEdge } from '../testing/edge.js';
import type { TestEdge } from '../testing/edge.js';
import { TEST_SYSTEM_SEED } from '../testing/product.js';
import { moveAppToOrg, OrgError } from '@punyts/statenet/edge';
import type { AppAccess, OrgStore } from '@punyts/statenet/edge';

let test: TestDatabase;
let edge: TestEdge;
let orgs: OrgStore;
let access: AppAccess;
let ana: string;
let ben: string;
let cai: string;
let opened: Map<string, StatenetParts>;

beforeEach(async () => {
    test = await edgeTestDatabase();
    opened = new Map();
    edge = await startTestEdge({ record, systemSeed: TEST_SYSTEM_SEED, database: test.db, host: '127.0.0.1', port: 0, report: { info: () => undefined }, starter: 'none', browser: NO_BROWSER });
    orgs = edge.stores.orgs;
    access = edge.access;
    const { accounts } = edge.stores;
    ana = (await accounts.signIn({ provider: 'oidc', subject: 'ana' }, { name: 'Ana', email: 'ana@acme.test', emailVerified: true })).id;
    ben = (await accounts.signIn({ provider: 'oidc', subject: 'ben' }, { name: 'Ben', email: 'ben@acme.test', emailVerified: true })).id;
    cai = (await accounts.signIn({ provider: 'oidc', subject: 'cai' }, { name: 'Cai', email: 'cai@acme.test', emailVerified: false })).id;
});

afterEach(async () => {
    for (const parts of opened.values()) await parts.close();
    await edge.stop();
    await test.drop();
});

/** A workspace's parts, as its services keep them: in its namespaces, with the `part` read model */
async function partsOf(workspaceId: string): Promise<UiPartRepository> {
    let found = opened.get(workspaceId);
    if (found === undefined) {
        found = createStatenetParts({ ownerId: workspaceId, storage: testRecord(test.db, () => workspaceId, workspaceSaves(), record) });
        opened.set(workspaceId, found);
    }
    return found.parts;
}

/** A workspace's instances */
const storageOf = (workspaceId: string): ServicesStorage => pgWorkspaceStorage(test.db, workspaceId, { namespaces: stateOf().forWorkspace(workspaceId), record: testRecord(test.db, () => workspaceId, undefined, record), objectStore: record });

async function appIn(workspaceId: string, name: string): Promise<string> {
    const parts = await partsOf(workspaceId);
    await parts.create({ kind: 'themes', name: 'brand', body: { tokens: { color: { primary: 'red' } } } as never });
    const created = await parts.create({ kind: 'apps', name, body: { home: 'home', themes: ['brand'], screens: { home: { root: { component: 'column' } } } } as never });
    if (created.kind !== 'created') throw new Error(created.kind);
    return created.part.id;
}

/** People's state changed as a server changes it: through an aggregate */
const stateOf = (): StateWriter => new StateWriter(new PgNamespaceWorkspaces(test.db), createAggregate(testRecord(test.db, async (address) => (await new PgNamespaceWorkspaces(test.db).of(address)) as string, workspaceSaves({ embedRecords: false }), record)));
/** The record every workspace's namespaces are in */
const record = memoryObjectStore();

const status = async (work: Promise<unknown>): Promise<number | undefined> => work.then(() => undefined).catch((error: unknown) => (error instanceof OrgError ? error.status : -1));

describe('AppAccess', () => {
    it("should give owners and makers manage, and others the highest of their own and their groups' entries", async () => {
        // Arrange
        const org = await orgs.create(ana, { name: 'Acme', slug: 'acme' });
        await orgs.accept((await orgs.invite(ana, org.id, { email: 'ben@acme.test', role: 'member' })).token, ben);
        const app = await appIn(org.workspaceId, 'inventory');
        const team = await orgs.createGroup(ana, org.id, 'Ops');

        // Act
        const before = await access.permission(ben, org.workspaceId, app);
        await access.setOpenToOrg(ana, org.workspaceId, app, true);
        const open = await access.permission(ben, org.workspaceId, app);
        await access.set(ana, org.workspaceId, app, { kind: 'group', id: team.id }, 'edit');
        await orgs.setGroupMember(ana, org.id, team.id, ben, true);
        const viaGroup = await access.permission(ben, org.workspaceId, app);
        const benChanges = await status(access.set(ben, org.workspaceId, app, { kind: 'user', id: ben }, 'manage'));
        await orgs.setGroupMember(ana, org.id, team.id, ben, false);
        const afterGroup = await access.permission(ben, org.workspaceId, app);

        // Assert
        expect(await access.permission(ana, org.workspaceId, app)).toBe('manage');
        expect(before).toBeUndefined();
        expect(open).toBe('use');
        expect(viaGroup).toBe('edit');
        expect(benChanges).toBe(403);
        expect(afterGroup).toBe('use');
        expect(await access.permission(cai, org.workspaceId, app)).toBeUndefined();
        expect(await access.locate(ben, app)).toEqual({ workspaceId: org.workspaceId, orgId: org.id, permission: 'use' });
        expect(await access.locate(cai, app)).toBeUndefined();
    });
});

describe('moveAppToOrg', () => {
    it('should move an app with its id, instances, data, chat and links, and copy the parts it reaches', async () => {
        // Arrange
        const org = await orgs.create(ben, { name: 'Acme', slug: 'acme' });
        await orgs.accept((await orgs.invite(ben, org.id, { email: 'ana@acme.test', role: 'builder' })).token, ana);
        await appIn(org.workspaceId, 'tracker');
        const app = await appIn(ana, 'tracker');
        const mine = storageOf(ana);
        await mine.instances(ana).write(app, {}, { route: { screen: 'edit' } });
        await mine.instances(ben).writeData(app, 'notes', { model: 'note', records: { a: { text: 'one' } } });
        await new Chats(test.db).append(ana, app, { role: 'person', text: 'Make it blue', at: new Date().toISOString() });
        const link = await edge.stores.grants.create(ana, { id: app, name: 'tracker' }, 'use', ana);

        // Act
        const moved = await moveAppToOrg(edge.stores, stateOf(), partsOf, { userId: ana, appId: app, orgId: org.id, functions: [] });

        // Assert
        const theirs = storageOf(org.workspaceId);
        expect(moved).toMatchObject({ appId: app, name: 'tracker-2', missingFunctions: [] });
        expect(await (await partsOf(ana)).findById('apps', app)).toBeUndefined();
        expect(await (await partsOf(ana)).findByName('themes', 'brand')).toBeDefined();
        expect((await (await partsOf(org.workspaceId)).findById('apps', app))?.name).toBe('tracker-2');
        expect((await theirs.instances(ana).get(app)).value).toEqual({ route: { screen: 'edit' } });
        expect((await theirs.instances(ben).getData(app, 'notes')).value?.records).toEqual({ a: { text: 'one' } });
        expect((await new Chats(test.db).read(ana, app, org.workspaceId)).map((entry) => entry.text)).toEqual(['Make it blue']);
        expect((await edge.stores.grants.byToken(link.token))?.ownerId).toBe(org.workspaceId);
        expect(await access.locate(ana, app)).toEqual({ workspaceId: org.workspaceId, orgId: org.id, permission: 'manage' });
        expect((await orgs.auditLog(ben, org.id)).map((event) => event['action'])).toContain('app.moved_in');
    });

    it("should copy the bytes its instances refer to into the org's byte store, so their bytes read there", async () => {
        // Arrange
        const org = await orgs.create(ben, { name: 'Acme', slug: 'acme' });
        await orgs.accept((await orgs.invite(ben, org.id, { email: 'ana@acme.test', role: 'builder' })).token, ana);
        const app = await appIn(ana, 'album');
        const { permissions } = edge.stores;
        const [fromNumber, intoNumber] = [(await permissions.numberOf(ana)) as string, (await permissions.numberOf(org.id)) as string];
        const bytes = new Uint8Array(1024 * 1024 + 5).map((_, index) => index % 251);
        const put = await new PgByteStore(test.db, ana).put(fromNumber, bytes, 10 * 1024 * 1024);
        if (put.kind !== 'stored') throw new Error(put.kind);
        await storageOf(ana).instances(ana).write(app, {}, { data: { photo: { type: 'model/gltf-binary', codec: '', size: put.size, segments: { s0: { at: 0, bytes: { '@bytes': put.hash, size: put.size } } } } } });

        // Act
        await moveAppToOrg(edge.stores, stateOf(), partsOf, { userId: ana, appId: app, orgId: org.id, functions: [] });

        // Assert
        const theirs = new PgByteStore(test.db, org.workspaceId);
        const read = await theirs.open(intoNumber, put.hash);
        expect(await theirs.stat(intoNumber, put.hash)).toMatchObject({ size: bytes.byteLength });
        expect(Buffer.from(await readAll(read as AsyncIterable<Uint8Array>)).equals(Buffer.from(bytes))).toBe(true);
    });

    it('should list the functions the moved app names that the server does not run, and record them', async () => {
        // Arrange
        const org = await orgs.create(ben, { name: 'Acme', slug: 'acme' });
        await orgs.accept((await orgs.invite(ben, org.id, { email: 'ana@acme.test', role: 'builder' })).token, ana);
        const logic = { computes: { tax: { inputs: {}, run: '$.functions.host.tax', outputs: {} } }, effects: { fetch: { request: '$.runtime.request', run: '$.functions.host.http', status: '$.runtime.status' } } };
        const created = await (await partsOf(ana)).create({ kind: 'apps', name: 'shop', body: { home: 'home', screens: { home: { root: { component: 'column' } } }, logic } as never });
        if (created.kind !== 'created') throw new Error(created.kind);
        const http = { id: '00000000-0000-4000-8000-000000000001', path: '$.functions.host.http', kind: 'effect', runs: ['server'], summary: 'HTTP', inputs: {}, outputs: {} } as const;

        // Act
        const moved = await moveAppToOrg(edge.stores, stateOf(), partsOf, { userId: ana, appId: created.part.id, orgId: org.id, functions: [http] });

        // Assert
        expect(moved.missingFunctions).toEqual(['$.functions.host.tax']);
        const event = (await orgs.auditLog(ben, org.id)).find((entry) => entry['action'] === 'app.moved_in');
        expect(event?.['detail']).toMatchObject({ missingFunctions: ['$.functions.host.tax'] });
    });

    it('should finish a move cut short after its commit when tried again, copying and recording it once', async () => {
        // Arrange
        const org = await orgs.create(ben, { name: 'Acme', slug: 'acme' });
        await orgs.accept((await orgs.invite(ben, org.id, { email: 'ana@acme.test', role: 'builder' })).token, ana);
        await appIn(org.workspaceId, 'tracker');
        const app = await appIn(ana, 'tracker');
        await storageOf(ana).instances(ana).write(app, {}, { route: { screen: 'edit' } });
        // the server stops while people's state is moved, after the parts were copied and the move committed
        const cut = { move: async () => Promise.reject(new Error('connection lost')) } as unknown as StateWriter;
        const first = await status(moveAppToOrg(edge.stores, cut, partsOf, { userId: ana, appId: app, orgId: org.id, functions: [] }));
        const row = await edge.stores.appMoves.pending(ana, app);

        // Act
        const moved = await moveAppToOrg(edge.stores, stateOf(), partsOf, { userId: ana, appId: app, orgId: org.id, functions: [] });

        // Assert
        expect(first).toBe(-1);
        expect(row).toMatchObject({ moved: true, copied: { name: 'tracker-2' } });
        expect(moved).toMatchObject({ appId: app, name: 'tracker-2' });
        expect((await (await partsOf(org.workspaceId)).list('apps')).map((part) => part.name)).toEqual(['tracker', 'tracker-2']);
        expect(await (await partsOf(ana)).findById('apps', app)).toBeUndefined();
        expect((await storageOf(org.workspaceId).instances(ana).get(app)).value).toEqual({ route: { screen: 'edit' } });
        expect((await orgs.auditLog(ben, org.id)).filter((event) => event['action'] === 'app.moved_in')).toHaveLength(1);
        expect(await edge.stores.appMoves.pending(ana, app)).toBeUndefined();
    });

    it('should take up a move whose copy landed before it was recorded, without copying the app again', async () => {
        // Arrange
        const org = await orgs.create(ben, { name: 'Acme', slug: 'acme' });
        await orgs.accept((await orgs.invite(ben, org.id, { email: 'ana@acme.test', role: 'builder' })).token, ana);
        const app = await appIn(ana, 'tracker');
        // the pending move was written and the parts copied, and the server stopped before it recorded the copy
        await edge.stores.appMoves.start(ana, app, org.id);
        const theirs = await partsOf(org.workspaceId);
        await theirs.create({ kind: 'themes', name: 'brand', body: { tokens: {} } as never });
        const copy = await theirs.create({ kind: 'apps', name: 'tracker', id: app, body: { home: 'home', themes: ['brand'], screens: { home: { root: { component: 'column' } } } } as never });

        // Act
        const moved = await moveAppToOrg(edge.stores, stateOf(), partsOf, { userId: ana, appId: app, orgId: org.id, functions: [] });

        // Assert
        expect(copy.kind).toBe('created');
        expect(moved).toEqual({ appId: app, name: 'tracker', parts: [], missingFunctions: [] });
        expect((await theirs.list('apps')).map((part) => part.name)).toEqual(['tracker']);
        expect(await (await partsOf(ana)).findById('apps', app)).toBeUndefined();
        expect(await access.locate(ana, app)).toEqual({ workspaceId: org.workspaceId, orgId: org.id, permission: 'manage' });
    });

    it('should refuse a member who is not a builder, and leave the app where it was', async () => {
        // Arrange
        const org = await orgs.create(ben, { name: 'Acme', slug: 'acme' });
        await orgs.accept((await orgs.invite(ben, org.id, { email: 'ana@acme.test', role: 'member' })).token, ana);
        const app = await appIn(ana, 'diary');

        // Act
        const refused = await status(moveAppToOrg(edge.stores, stateOf(), partsOf, { userId: ana, appId: app, orgId: org.id, functions: [] }));

        // Assert
        expect(refused).toBe(403);
        expect(await (await partsOf(ana)).findById('apps', app)).toBeDefined();
    });

    it('should refuse to move a starter app, whose id is the same in every workspace, and leave it where it was', async () => {
        // Arrange
        const org = await orgs.create(ben, { name: 'Acme', slug: 'acme' });
        await orgs.accept((await orgs.invite(ben, org.id, { email: 'ana@acme.test', role: 'builder' })).token, ana);
        const starter = starterId('apps/tracker');
        const created = await (await partsOf(ana)).create({ kind: 'apps', name: 'tracker', id: starter, body: { home: 'home', screens: { home: { root: { component: 'column' } } } } as never });

        // Act
        const refused = await status(moveAppToOrg(edge.stores, stateOf(), partsOf, { userId: ana, appId: starter, orgId: org.id, functions: [] }));

        // Assert
        expect(created.kind).toBe('created');
        expect(refused).toBe(409);
        expect(await (await partsOf(ana)).findById('apps', starter)).toBeDefined();
        expect(await edge.stores.appMoves.pending(ana, starter)).toBeUndefined();
    });
});
