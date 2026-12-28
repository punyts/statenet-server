import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { resolve, sep } from 'node:path';
import { flushAssetBytes, OrgError, SERVER_ACTOR, writeFileAsset } from '@punyts/statenet/edge';
import type { FileAssetHeader, FileAssetType, RunningEdge } from '@punyts/statenet/edge';
import type { StateUiServices } from '@punyts/statenet/stateui';
import type { HostTask } from './options.js';

/** How many files are written between two flushes of the byte tier, so memory stays flat */
export const ASSET_BATCH = 25;

/** One file of a converter's manifest */
interface ManifestEntry {
    readonly name: string;
    readonly file: string;
    /** The pack the asset belongs to (`darkFantasy`, `generic`): its bundle is `<prefix>.<pack>.bundle` */
    readonly pack?: string;
    readonly title?: string;
    readonly summary?: string;
    readonly taxonomy?: string;
    readonly tags?: readonly string[];
    readonly purposes?: readonly string[];
    readonly textures?: Readonly<Record<string, string>>;
    readonly bounds?: readonly number[];
    readonly clips?: readonly string[];
    readonly colliders?: readonly unknown[];
    readonly source?: string;
    readonly path?: string;
    readonly format?: string;
}

/** A converter's output (docs/design/magnetic-market.md, "The Synty org"): the package, then its files by type */
export interface AssetManifest {
    readonly pack: { readonly name: string; readonly title: string; readonly source?: string; readonly credit?: string; readonly prefix?: string };
    readonly sources?: readonly ManifestEntry[];
    readonly textures?: readonly ManifestEntry[];
    readonly models?: readonly ManifestEntry[];
}

/** What a load did */
export interface AssetLoad {
    readonly written: number;
    readonly unchanged: number;
    readonly bundles: readonly string[];
}

const FIELDS: Readonly<Record<FileAssetType, readonly (keyof ManifestEntry)[]>> = {
    source: ['title', 'summary', 'taxonomy', 'tags', 'purposes', 'path', 'format', 'source'],
    texture: ['title', 'summary', 'taxonomy', 'tags', 'purposes'],
    model: ['title', 'summary', 'taxonomy', 'tags', 'purposes', 'textures', 'bounds', 'clips', 'colliders', 'source']
};

/** A pack name as a title: `darkFantasy` is `Dark Fantasy` */
const titleOf = (name: string): string => name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/^./, (first) => first.toUpperCase());

/** Runs `org` or `assets` on a running edge, printing what it did */
export async function runHostTask(server: Pick<RunningEdge, 'orgs' | 'stores' | 'workspaces'>, task: HostTask, print: (line: string) => void): Promise<void> {
    const orgNamed = async (slug: string) => {
        const org = await server.orgs.bySlug(slug);
        if (org === undefined) throw new OrgError(404, `There is no org ${slug}.`);
        return org;
    };
    switch (task.kind) {
        case 'org-create': {
            const existing = await server.orgs.bySlug(task.slug);
            if (existing !== undefined) {
                print(`org ${task.slug} is there already (workspace ${existing.workspaceId})`);
                return;
            }
            const org = await server.orgs.create(undefined, { name: task.name, slug: task.slug });
            print(`made org ${org.slug} (workspace ${org.workspaceId})`);
            return;
        }
        case 'org-grant':
        case 'org-revoke': {
            const [publisher, reader] = [await orgNamed(task.publisher), await orgNamed(task.reader)];
            if (task.kind === 'org-grant') await server.stores.library.grant(SERVER_ACTOR, publisher.id, reader.workspaceId);
            else await server.stores.library.revoke(SERVER_ACTOR, publisher.id, reader.workspaceId);
            print(`${task.kind === 'org-grant' ? 'granted' : 'revoked'} ${publisher.slug}'s library ${task.kind === 'org-grant' ? 'to' : 'from'} ${reader.slug}`);
            return;
        }
        case 'org-bytes': {
            const org = await orgNamed(task.slug);
            await server.stores.library.setBytes(SERVER_ACTOR, org.id, task.bytes);
            print(task.bytes === null ? `${org.slug} keeps the default storage` : `${org.slug} may keep ${(task.bytes / 1024 ** 3).toFixed(2)} GiB`);
            return;
        }
        case 'assets-load': {
            const org = await orgNamed(task.org);
            const release = server.workspaces.retain(org.workspaceId);
            try {
                const manifest = JSON.parse(await readFile(resolve(task.dir, 'manifest.json'), 'utf8')) as AssetManifest;
                const loaded = await loadAssets(await server.workspaces.get(org.workspaceId), task.dir, manifest, print);
                print(`loaded ${loaded.written} assets, ${loaded.unchanged} unchanged; bundles ${loaded.bundles.join(', ')}`);
            } finally {
                release();
            }
            return;
        }
    }
}

/**
 * Loads a converter's output folder into a workspace (docs/design/magnetic-market.md, "Asset upload"): every source,
 * then every texture, then every model, each written as an asset through `writeFileAsset` and released, in batches of
 * `ASSET_BATCH` with the byte tier flushed between them; then, per pack, the bundle `<prefix>.<pack>.bundle` naming its
 * textures and models and `<prefix>.<pack>.sources` naming its sources, free with the pack's credit, written and
 * released. An asset already holding the same file and fields, and a bundle already naming the same assets, are left as
 * they are, so a second load, or another package of a shared pack, writes only what changed. A bundle keeps the assets
 * an earlier load named
 */
export async function loadAssets(services: StateUiServices, dir: string, manifest: AssetManifest, print: (line: string) => void): Promise<AssetLoad> {
    const root = resolve(dir);
    const prefix = manifest.pack.prefix ?? manifest.pack.name;
    let written = 0;
    let unchanged = 0;
    /** Per pack, its bundle's assets and its sources bundle's */
    const packs = new Map<string, { assets: string[]; sources: string[] }>();
    const phases: ReadonlyArray<readonly [FileAssetType, readonly ManifestEntry[]]> = [
        ['source', manifest.sources ?? []],
        ['texture', manifest.textures ?? []],
        ['model', manifest.models ?? []]
    ];
    for (const [type, entries] of phases) {
        for (let start = 0; start < entries.length; start += ASSET_BATCH) {
            const batch = entries.slice(start, start + ASSET_BATCH);
            try {
                for (const entry of batch) {
                    const path = resolve(root, entry.file);
                    if (path !== root && !path.startsWith(root + sep)) throw new Error(`${entry.name}: its file is outside the folder`);
                    const bytes = new Uint8Array(await readFile(path));
                    const header: FileAssetHeader = { ...Object.fromEntries(FIELDS[type].filter((field) => entry[field] !== undefined).map((field) => [field, entry[field]])) };
                    if (type !== 'texture' && header.source === undefined && manifest.pack.source !== undefined) header.source = manifest.pack.source;
                    const answer = await writeFileAsset(services, entry.name, type, bytes, header);
                    if (answer.kind === 'quota') throw new Error(`${entry.name}: the org's storage is full (statenet-server org bytes <slug> <GiB>)`);
                    if (answer.kind === 'too-large') throw new Error(`${entry.name}: a file is at most 100 MiB`);
                    if (answer.kind === 'unsupported-type') throw new Error(`${entry.name}: ${type === 'model' ? 'not a GLB 2 file' : 'not a PNG or JPEG file'}`);
                    if (answer.kind === 'invalid') throw new Error(`${entry.name}: ${answer.message}`);
                    if (answer.kind === 'written') written++;
                    else unchanged++;
                    await releaseOf(services, 'assets', entry.name);
                    const pack = packs.get(entry.pack ?? manifest.pack.name) ?? { assets: [], sources: [] };
                    (type === 'source' ? pack.sources : pack.assets).push(entry.name);
                    packs.set(entry.pack ?? manifest.pack.name, pack);
                }
            } finally {
                await flushAssetBytes(services);
            }
            print(`${type}s ${Math.min(start + ASSET_BATCH, entries.length)}/${entries.length}`);
        }
    }
    const bundles: string[] = [];
    for (const [pack, names] of packs) {
        const title = pack === manifest.pack.name ? manifest.pack.title : titleOf(pack);
        for (const [suffix, assets, summary] of [
            ['bundle', names.assets, `The models and textures of ${title}`],
            ['sources', names.sources, `The original files of ${title}, kept as they were sent`]
        ] as const) {
            if (assets.length === 0) continue;
            const name = `${prefix}.${pack}.${suffix}`;
            await writeBundle(services, name, {
                title: suffix === 'bundle' ? title : `${title} sources`,
                summary,
                sources: manifest.pack.source === undefined ? [] : [manifest.pack.source],
                assets,
                ...(manifest.pack.credit !== undefined && { credit: manifest.pack.credit })
            });
            await releaseOf(services, 'bundles', name);
            bundles.push(name);
        }
    }
    return { written, unchanged, bundles };
}

/** Writes a bundle naming the assets beside those it names already, unless it names them all with the same header */
async function writeBundle(services: StateUiServices, name: string, bundle: { readonly title: string; readonly summary: string; readonly sources: readonly string[]; readonly assets: readonly string[]; readonly credit?: string }): Promise<void> {
    const current = await services.parts.findByName('bundles', name);
    const named = (current?.body as { parts?: { assets?: unknown } } | undefined)?.parts?.assets;
    const kept = Array.isArray(named) ? named.filter((each): each is string => typeof each === 'string') : [];
    const assets = [...kept, ...bundle.assets.filter((each) => !kept.includes(each))];
    const body = { title: bundle.title, summary: bundle.summary, sources: [...bundle.sources], parts: { assets }, terms: { licence: 'free', ...(bundle.credit !== undefined && { credit: bundle.credit }) } };
    if (current !== undefined) {
        const { ['@version']: _version, ...rest } = current.body as unknown as Record<string, unknown>;
        if (isDeepStrictEqual(rest, body)) return;
    }
    const result = await services.useCases.writeLibraryPart.execute({ kind: 'bundles', name, body, ...(current !== undefined && { expectedRevision: current.revision }) });
    if (result.kind !== 'written') throw new Error(`The bundle ${name} was not written: ${result.kind === 'invalid' ? result.errors.map((error) => error.message).join('; ') : result.kind}`);
}

/** Releases a part: a part unchanged since its last release keeps it */
async function releaseOf(services: StateUiServices, kind: 'assets' | 'bundles', name: string): Promise<void> {
    const released = await services.useCases.releasePart.execute({ kind, name, publish: true });
    if (released.kind === 'released' || released.kind === 'planned') return;
    const reason =
        released.kind === 'invalid-part'
            ? released.errors.map((error) => error.message).join('; ')
            : released.kind === 'missing-targets'
              ? `it names parts this owner lacks: ${released.missing.map((part) => part.name).join(', ')}`
              : released.kind === 'invalid'
                ? released.reason
                : released.kind;
    throw new Error(`${name} was not released: ${reason}`);
}
