import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { resolve, sep } from 'node:path';
import { flushAssetBytes, OrgError, SERVER_ACTOR, writeFileAssets } from '@punyts/statenet/edge';
import type { AssetFile, FileAssetHeader, FileAssetType, RunningEdge } from '@punyts/statenet/edge';
import type { StateUiServices } from '@punyts/statenet/stateui';
import type { HostTask } from './options.js';

/**
 * How many files are written and released together: their writes and their releases are each one save of the parts
 * (`writeFileAssets`, `ReleasePart.executeAll`), and the byte tier is flushed between batches, so memory stays flat
 */
export const ASSET_BATCH = 25;

/** How many assets one removal writes: a write of assets takes at most 50 operations */
const REMOVE_BATCH = 50;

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
    /** Assets of the same package the folder no longer has, removed with `prune` */
    readonly removed: number;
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
                const loaded = await loadAssets(await server.workspaces.get(org.workspaceId), task.dir, manifest, print, { prune: task.prune });
                print(`loaded ${loaded.written} assets, ${loaded.unchanged} unchanged${task.prune ? `, ${loaded.removed} removed` : ''}; bundles ${loaded.bundles.join(', ')}`);
            } finally {
                release();
            }
            return;
        }
    }
}

/**
 * The source an asset of a shared pack (another pack than the manifest's, such as Synty's generic characters) already
 * holds: several packages carry the same shared assets, and stamping each load's package on them would rewrite them on
 * every load. Undefined for an asset of the manifest's own pack, and for one not stored yet
 */
async function sharedSource(services: StateUiServices, entry: ManifestEntry, manifest: AssetManifest): Promise<string | undefined> {
    if ((entry.pack ?? manifest.pack.name) === manifest.pack.name) return undefined;
    const body = (await services.parts.findByName('assets', entry.name))?.body as { source?: unknown } | undefined;
    return typeof body?.source === 'string' ? body.source : undefined;
}

/**
 * Loads a converter's output folder into a workspace (docs/design/magnetic-market.md, "Asset upload"): every source,
 * then every texture, then every model, each written as an asset through `writeFileAsset` and released, in batches of
 * `ASSET_BATCH` with the byte tier flushed between them; then, per pack, the bundle `<prefix>.<pack>.bundle` naming its
 * textures and models and `<prefix>.<pack>.sources` naming its sources, free with the pack's credit, written and
 * released. An asset already holding the same file and fields, and a bundle already naming the same assets, are left as
 * they are (an asset of a shared pack keeps the source an earlier package gave it), so a second load, or another package of a shared pack, writes only what changed. A bundle keeps the assets
 * an earlier load named, unless `prune`: then each asset of the pack that came from the same package edition (its
 * `source` is the manifest's) and that the folder no longer has is removed, from the bundles and as an asset. Another
 * package's assets in a shared pack, and textures, which carry no edition, stay
 */
export async function loadAssets(services: StateUiServices, dir: string, manifest: AssetManifest, print: (line: string) => void, options: { readonly prune?: boolean } = {}): Promise<AssetLoad> {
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
                const files: AssetFile[] = [];
                for (const entry of batch) {
                    const path = resolve(root, entry.file);
                    if (path !== root && !path.startsWith(root + sep)) throw new Error(`${entry.name}: its file is outside the folder`);
                    const bytes = new Uint8Array(await readFile(path));
                    const header: FileAssetHeader = { ...Object.fromEntries(FIELDS[type].filter((field) => entry[field] !== undefined).map((field) => [field, entry[field]])) };
                    if (type !== 'texture' && header.source === undefined && manifest.pack.source !== undefined) header.source = (await sharedSource(services, entry, manifest)) ?? manifest.pack.source;
                    files.push({ name: entry.name, type, bytes, header });
                }
                const answers = await writeFileAssets(services, files);
                for (const [index, entry] of batch.entries()) {
                    const answer = answers[index] as (typeof answers)[number];
                    if (answer.kind === 'quota') throw new Error(`${entry.name}: the org's storage is full (statenet-server org bytes <slug> <GiB>)`);
                    if (answer.kind === 'too-large') throw new Error(`${entry.name}: a file is at most 100 MiB`);
                    if (answer.kind === 'unsupported-type') throw new Error(`${entry.name}: ${type === 'model' ? 'not a GLB 2 file' : 'not a PNG or JPEG file'}`);
                    if (answer.kind === 'invalid') throw new Error(`${entry.name}: ${answer.message}`);
                    if (answer.kind === 'written') written++;
                    else unchanged++;
                    const pack = packs.get(entry.pack ?? manifest.pack.name) ?? { assets: [], sources: [] };
                    (type === 'source' ? pack.sources : pack.assets).push(entry.name);
                    packs.set(entry.pack ?? manifest.pack.name, pack);
                }
                await releaseAll(services, 'assets', batch.map((entry) => entry.name));
            } finally {
                await flushAssetBytes(services);
            }
            print(`${type}s ${Math.min(start + ASSET_BATCH, entries.length)}/${entries.length}`);
        }
    }
    const bundles: string[] = [];
    let removed = 0;
    for (const [pack, names] of packs) {
        const title = pack === manifest.pack.name ? manifest.pack.title : titleOf(pack);
        const gone = options.prune === true && manifest.pack.source !== undefined ? await leftovers(services, `${prefix}.${pack}.`, [...names.assets, ...names.sources], manifest.pack.source) : [];
        const touched: string[] = [];
        for (const [suffix, assets, summary] of [
            ['bundle', names.assets, `The models and textures of ${title}`],
            ['sources', names.sources, `The original files of ${title}, kept as they were sent`]
        ] as const) {
            const name = `${prefix}.${pack}.${suffix}`;
            // a bundle this folder names nothing in is still rewritten when it names an asset to remove
            if (assets.length === 0 && !namedBy(await services.parts.findByName('bundles', name)).some((each) => gone.includes(each))) continue;
            await writeBundle(services, name, {
                title: suffix === 'bundle' ? title : `${title} sources`,
                summary,
                sources: manifest.pack.source === undefined ? [] : [manifest.pack.source],
                assets,
                gone,
                ...(manifest.pack.credit !== undefined && { credit: manifest.pack.credit })
            });
            touched.push(name);
        }
        // out of the bundles first, so their releases name none of them; then the assets themselves
        for (let start = 0; start < gone.length; start += REMOVE_BATCH) {
            const batch = gone.slice(start, start + REMOVE_BATCH);
            const result = await services.useCases.writeAssets.execute({ operations: batch.map((each) => ({ op: 'remove' as const, name: each })) });
            if (result.kind !== 'written') throw new Error(`The assets of ${pack} the folder no longer has were not removed: ${result.kind === 'invalid' ? result.errors.map((error) => error.message).join('; ') : result.error.message}`);
            removed += batch.length;
        }
        if (gone.length > 0) print(`${pack}: removed ${gone.length} the folder no longer has`);
        for (const name of touched) {
            await releaseOf(services, 'bundles', name);
            bundles.push(name);
        }
    }
    return { written, unchanged, removed, bundles };
}

/**
 * The org's assets named `<prefix>.<pack>.…` that this load does not have and that came from the same package edition:
 * found among all its assets, not through the bundles, so a load stopped after a bundle was written still finds them
 */
async function leftovers(services: StateUiServices, namePrefix: string, loaded: readonly string[], source: string): Promise<string[]> {
    const keep = new Set(loaded);
    const gone: string[] = [];
    for (const { name } of await services.parts.list('assets')) {
        if (!name.startsWith(namePrefix) || keep.has(name)) continue;
        const asset = await services.parts.findByName('assets', name);
        if ((asset?.body as { source?: unknown } | undefined)?.source === source) gone.push(name);
    }
    return gone;
}

/** The asset names a bundle's body lists */
function namedBy(bundle: { readonly body: unknown } | undefined): string[] {
    const named = (bundle?.body as { parts?: { assets?: unknown } } | undefined)?.parts?.assets;
    return Array.isArray(named) ? named.filter((each): each is string => typeof each === 'string') : [];
}

/**
 * Writes a bundle naming the assets beside those it names already, less `gone`, unless it names them all with the same
 * header
 */
async function writeBundle(services: StateUiServices, name: string, bundle: { readonly title: string; readonly summary: string; readonly sources: readonly string[]; readonly assets: readonly string[]; readonly gone?: readonly string[]; readonly credit?: string }): Promise<void> {
    const current = await services.parts.findByName('bundles', name);
    const kept = namedBy(current).filter((each) => !(bundle.gone ?? []).includes(each));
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
    await releaseAll(services, kind, [name]);
}

/** Releases parts together, in one write of those that changed since their last release */
async function releaseAll(services: StateUiServices, kind: 'assets' | 'bundles', names: readonly string[]): Promise<void> {
    const results = await services.useCases.releasePart.executeAll(names.map((name) => ({ kind, name })));
    for (const [index, released] of results.entries()) {
        if (released.kind !== 'released' && released.kind !== 'planned') throw new Error(`${names[index]} was not released: ${reasonOf(released)}`);
    }
}

function reasonOf(released: Awaited<ReturnType<StateUiServices['useCases']['releasePart']['execute']>>): string {
    const reason =
        released.kind === 'invalid-part'
            ? released.errors.map((error) => error.message).join('; ')
            : released.kind === 'missing-targets'
              ? `it names parts this owner lacks: ${released.missing.map((part) => part.name).join(', ')}`
              : released.kind === 'invalid'
                ? released.reason
                : released.kind;
    return reason;
}
