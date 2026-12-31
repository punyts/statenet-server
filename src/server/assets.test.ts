import { mkdtemp, mkdir, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TestDatabase } from '@punyts/statenet-pg/testing';
import { edgeTestDatabase } from '../testing/testDb.js';
import { NO_BROWSER, setMember, startTestEdge } from '../testing/edge.js';
import type { TestEdge } from '../testing/edge.js';
import { TEST_SYSTEM_SEED } from '../testing/product.js';
import { runHostTask } from '../hostTasks.js';
import type { AssetManifest } from '../hostTasks.js';

/** A PNG's signature and header: what the edge reads a picture's size from */
function png(width: number, height: number, extra = 0): Uint8Array {
    const bytes = new Uint8Array(33 + extra);
    bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
    const view = new DataView(bytes.buffer);
    view.setUint32(16, width);
    view.setUint32(20, height);
    bytes.set([8, 6, 0, 0, 0], 24);
    return bytes;
}

/** A GLB 2 header with an empty JSON chunk */
function glb(): Uint8Array {
    const json = new TextEncoder().encode('{"asset":{"version":"2.0"}}  ');
    const bytes = new Uint8Array(20 + json.length);
    const view = new DataView(bytes.buffer);
    bytes.set([0x67, 0x6c, 0x54, 0x46]);
    view.setUint32(4, 2, true);
    view.setUint32(8, bytes.length, true);
    view.setUint32(12, json.length, true);
    bytes.set([0x4a, 0x53, 0x4f, 0x4e], 16);
    bytes.set(json, 20);
    return bytes;
}

describe('The asset routes and the asset load', () => {
    let database: TestDatabase;
    let edge: TestEdge;
    let alice: string;
    let bob: string;
    let dir: string;
    const lines: string[] = [];

    async function signIn(user: string): Promise<string> {
        const response = await fetch(`${edge.origin}/signin/dev`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ user }).toString(), redirect: 'manual' });
        return (response.headers.get('set-cookie') ?? '').split(';')[0] as string;
    }

    const upload = (path: string, cookie: string | undefined, bytes: Uint8Array): Promise<Response> =>
        fetch(`${edge.origin}${path}`, { method: 'POST', headers: { ...(cookie !== undefined && { Cookie: cookie }), Origin: edge.origin, 'Content-Type': 'application/octet-stream' }, body: bytes });

    const read = (path: string, cookie: string, headers: Record<string, string> = {}): Promise<Response> => fetch(`${edge.origin}${path}`, { headers: { Cookie: cookie, ...headers } });

    const print = (line: string): void => {
        lines.push(line);
    };

    beforeAll(async () => {
        database = await edgeTestDatabase();
        edge = await startTestEdge({ systemSeed: TEST_SYSTEM_SEED, database: database.db, host: '127.0.0.1', port: 0, report: { info: () => undefined }, devUsers: ['alice', 'bob'], starter: 'none', browser: NO_BROWSER });
        alice = await signIn('alice');
        bob = await signIn('bob');
        const aliceId = (await edge.sessions.find(alice.split('=')[1] as string))?.userId as string;
        const bobId = (await edge.sessions.find(bob.split('=')[1] as string))?.userId as string;
        await runHostTask(edge, { kind: 'org-create', slug: 'synty', name: 'Synty' }, print);
        await runHostTask(edge, { kind: 'org-create', slug: 'geekshake', name: 'Geekshake' }, print);
        await setMember(edge, (await edge.orgs.bySlug('synty'))?.id as string, aliceId, 'owner');
        await setMember(edge, (await edge.orgs.bySlug('geekshake'))?.id as string, bobId, 'owner');
        dir = await mkdtemp(join(tmpdir(), 'assets-load-'));
        await mkdir(join(dir, 'textures'));
        await mkdir(join(dir, 'models'));
        await mkdir(join(dir, 'sources'));
        await writeFile(join(dir, 'textures', 'wood.png'), png(64, 32));
        await writeFile(join(dir, 'models', 'wagon.glb'), glb());
        await writeFile(join(dir, 'sources', 'wagon.fbx'), new TextEncoder().encode('Kaydara FBX Binary  \u0000 any bytes at all'));
        const manifest: AssetManifest = {
            pack: { name: 'darkFantasy', title: 'POLYGON Dark Fantasy', source: 'POLYGON Dark Fantasy 1.4.1', credit: 'Synty Studios', prefix: 'synty' },
            sources: [{ name: 'synty.darkFantasy.src.wagonFbx', file: 'sources/wagon.fbx', path: 'Models/Wagon.fbx', format: 'fbx', title: 'Wagon', taxonomy: 'scenes.sources', pack: 'darkFantasy' }],
            textures: [{ name: 'synty.generic.wood', file: 'textures/wood.png', title: 'Wood', taxonomy: 'textures.decals', pack: 'generic' }],
            models: [{ name: 'synty.darkFantasy.wagon', file: 'models/wagon.glb', title: 'Wagon', taxonomy: 'objects.props.furniture', pack: 'darkFantasy', textures: { base: 'synty.generic.wood' }, bounds: [1, 2, 3] }]
        };
        await writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest));
    });

    afterAll(async () => {
        await edge.stop();
        await database.drop();
        await rm(dir, { recursive: true, force: true });
    });

    it('should load a folder as released assets with one bundle per pack, and write nothing the second time', async () => {
        // Act
        lines.length = 0;
        await runHostTask(edge, { kind: 'assets-load', org: 'synty', dir, prune: false }, print);
        const first = lines.at(-1);
        lines.length = 0;
        await runHostTask(edge, { kind: 'assets-load', org: 'synty', dir, prune: false }, print);
        const second = lines.at(-1);
        const services = await edge.workspaces.get((await edge.orgs.bySlug('synty'))?.workspaceId as string);
        const bundle = await services.parts.findByName('bundles', 'synty.darkFantasy.bundle');
        const generic = await services.parts.findByName('bundles', 'synty.generic.bundle');
        const sources = await services.parts.findByName('bundles', 'synty.darkFantasy.sources');

        // Assert
        expect(first).toBe('loaded 3 assets, 0 unchanged; bundles synty.darkFantasy.bundle, synty.darkFantasy.sources, synty.generic.bundle');
        expect(second).toBe('loaded 0 assets, 3 unchanged; bundles synty.darkFantasy.bundle, synty.darkFantasy.sources, synty.generic.bundle');
        expect(bundle?.body).toMatchObject({ parts: { assets: ['synty.darkFantasy.wagon'] }, terms: { licence: 'free', credit: 'Synty Studios' }, sources: ['POLYGON Dark Fantasy 1.4.1'] });
        expect(generic?.body).toMatchObject({ title: 'Generic', parts: { assets: ['synty.generic.wood'] } });
        expect(sources?.body).toMatchObject({ parts: { assets: ['synty.darkFantasy.src.wagonFbx'] } });
    });

    it('should remove with --prune what the same package no longer has, and keep another package\'s assets', async () => {
        // Arrange
        const services = await edge.workspaces.get((await edge.orgs.bySlug('synty'))?.workspaceId as string);
        const manifest = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8')) as AssetManifest;
        const other = await mkdtemp(join(tmpdir(), 'assets-other-'));
        await mkdir(join(other, 'models'));
        await writeFile(join(other, 'models', 'cart.glb'), glb());
        await writeFile(join(other, 'manifest.json'), JSON.stringify({ pack: { ...manifest.pack, source: 'POLYGON Fantasy Kingdom 1.0' }, models: [{ name: 'synty.darkFantasy.cart', file: 'models/cart.glb', title: 'Cart', taxonomy: 'objects.props.furniture', pack: 'darkFantasy' }] }));
        await runHostTask(edge, { kind: 'assets-load', org: 'synty', dir: other, prune: false }, print);
        await writeFile(join(dir, 'manifest.json'), JSON.stringify({ ...manifest, models: [] }));

        // Act
        lines.length = 0;
        await runHostTask(edge, { kind: 'assets-load', org: 'synty', dir, prune: true }, print);
        await writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest));
        await runHostTask(edge, { kind: 'assets-load', org: 'synty', dir, prune: false }, print);
        await rm(other, { recursive: true, force: true });

        // Assert
        expect(lines).toContain('darkFantasy: removed 1 the folder no longer has');
        expect(lines.find((line) => line.startsWith('loaded'))).toContain('1 removed');
        expect(await services.parts.findByName('assets', 'synty.darkFantasy.cart')).toBeDefined();
        expect((await services.parts.findByName('bundles', 'synty.darkFantasy.bundle'))?.body).toMatchObject({ parts: { assets: ['synty.darkFantasy.cart', 'synty.darkFantasy.wagon'] } });
    });

    it('should leave a shared pack\'s asset as an earlier package wrote it when another package carries it', async () => {
        // Arrange
        const services = await edge.workspaces.get((await edge.orgs.bySlug('synty'))?.workspaceId as string);
        const folders: string[] = [];
        const folderOf = async (source: string): Promise<string> => {
            const folder = await mkdtemp(join(tmpdir(), 'assets-shared-'));
            folders.push(folder);
            await mkdir(join(folder, 'models'));
            await writeFile(join(folder, 'models', 'peasant.glb'), glb());
            await writeFile(join(folder, 'models', 'own.glb'), glb());
            await writeFile(join(folder, 'manifest.json'), JSON.stringify({
                pack: { name: source === 'POLYGON Knights 1.6.2' ? 'knights' : 'dungeon', title: source, source, prefix: 'synty' },
                models: [
                    { name: 'synty.generic.peasant', file: 'models/peasant.glb', title: 'Peasant', taxonomy: 'people', pack: 'generic' },
                    { name: `synty.${source === 'POLYGON Knights 1.6.2' ? 'knights' : 'dungeon'}.own`, file: 'models/own.glb', title: 'Own', taxonomy: 'objects.props.furniture' }
                ]
            }));
            return folder;
        };
        const dungeon = await folderOf('POLYGON Dungeon 1.10.4');
        const knights = await folderOf('POLYGON Knights 1.6.2');
        await runHostTask(edge, { kind: 'assets-load', org: 'synty', dir: dungeon, prune: false }, print);

        // Act
        lines.length = 0;
        await runHostTask(edge, { kind: 'assets-load', org: 'synty', dir: knights, prune: false }, print);
        const loaded = lines.find((line) => line.startsWith('loaded'));
        for (const folder of folders) await rm(folder, { recursive: true, force: true });

        // Assert
        expect(loaded).toMatch(/^loaded 1 assets, 1 unchanged;/);
        expect((await services.parts.findByName('assets', 'synty.generic.peasant'))?.body).toMatchObject({ source: 'POLYGON Dungeon 1.10.4' });
        expect((await services.parts.findByName('assets', 'synty.knights.own'))?.body).toMatchObject({ source: 'POLYGON Knights 1.6.2' });
    });

    it('should serve an asset to its org and to a granted reader, with ranges, and to no one else', async () => {
        // Arrange
        const path = '/assets/synty/synty.generic.wood/file';

        // Act
        const own = await read(path, alice);
        const refused = await read(path, bob);
        await runHostTask(edge, { kind: 'org-grant', publisher: 'synty', reader: 'geekshake' }, print);
        const granted = await read(path, bob);
        const etag = granted.headers.get('etag') as string;
        const again = await read(path, bob, { 'If-None-Match': etag });
        const range = await read(path, bob, { Range: 'bytes=0-7' });
        await runHostTask(edge, { kind: 'org-revoke', publisher: 'synty', reader: 'geekshake' }, print);
        const revoked = await read(path, bob);

        // Assert
        expect(own.status).toBe(200);
        expect(new Uint8Array(await own.arrayBuffer())).toEqual(png(64, 32));
        expect(refused.status).toBe(404);
        expect(granted.status).toBe(200);
        expect(granted.headers.get('cache-control')).toBe('private, max-age=31536000, immutable');
        expect(granted.headers.get('x-content-type-options')).toBe('nosniff');
        expect(granted.headers.get('content-type')).toBe('image/png');
        expect(again.status).toBe(304);
        expect(range.status).toBe(206);
        expect(new Uint8Array(await range.arrayBuffer())).toEqual(png(64, 32).slice(0, 8));
        expect(revoked.status).toBe(404);
    });

    it('should take an upload from the org\'s managers only, refusing a wrong type and a full store', async () => {
        // Act
        const meta = encodeURIComponent(JSON.stringify({ title: 'Stone', taxonomy: 'textures.decals' }));
        const anonymous = await upload(`/assets/synty/synty.generic.stone?type=texture&meta=${meta}`, undefined, png(8, 8));
        const outsider = await upload(`/assets/synty/synty.generic.stone?type=texture&meta=${meta}`, bob, png(8, 8));
        const written = await upload(`/assets/synty/synty.generic.stone?type=texture&meta=${meta}`, alice, png(8, 8));
        const unchanged = await upload(`/assets/synty/synty.generic.stone?type=texture&meta=${meta}`, alice, png(8, 8));
        const notGlb = await upload(`/assets/synty/synty.generic.rock?type=model`, alice, png(8, 8));
        const unknownField = await upload(`/assets/synty/synty.generic.rock?type=texture&meta=${encodeURIComponent('{"colour":"red"}')}`, alice, png(8, 8));
        const source = encodeURIComponent(JSON.stringify({ title: 'Data', taxonomy: 'scenes.sources', path: 'Data/a.bin', format: 'bin' }));
        // geekshake's workspace is not open yet, so its first write reads the limit
        await runHostTask(edge, { kind: 'org-bytes', slug: 'geekshake', bytes: 500 }, print);
        const small = await upload(`/assets/geekshake/geekshake.small?type=source&meta=${source}`, bob, png(8, 8, 100));
        const full = await upload(`/assets/geekshake/geekshake.big?type=source&meta=${source}`, bob, png(8, 8, 1000));

        // Assert
        expect(anonymous.status).toBe(401);
        expect(outsider.status).toBe(404);
        expect(written.status).toBe(201);
        expect(await written.json()).toMatchObject({ name: 'synty.generic.stone', type: 'texture', written: true });
        expect(unchanged.status).toBe(200);
        expect(notGlb.status).toBe(415);
        expect(unknownField.status).toBe(400);
        expect(await small.text()).toContain('"written":true');
        expect(full.status).toBe(413);
    });

    it('should serve the market to a signed-in person', async () => {
        // Act
        const market = await read('/market', bob);

        // Assert
        expect(market.status).toBe(200);
        expect(market.headers.get('content-type')).toContain('text/html');
    });
});
