import { createRequire } from 'node:module';
import * as components from '@punyts/stateui-components';
import { createFileByteStore } from '@punyts/statenet';
import { magneticAgent } from '@punyts/magnetic-agent';
import { MARKET_SEED_DIR, magneticMarket } from '@punyts/magnetic-market';
import { createS3ObjectStore, startEdge } from '@punyts/statenet/edge';
import { memoryObjectStore } from '@punyts/state-sync/authority';
import type { ObjectStore } from '@punyts/state-sync/authority';
import type { AgentBrowsers, EdgeAgentOptions, EdgeBackend, EdgeMarketOptions, EdgeOptions, EdgeSearch, EdgeStores, RunningEdge } from '@punyts/statenet/edge';
import { GUIDE_FALLBACK_TOPIC, GUIDE_TOPICS, readStateUiLibrary } from '@punyts/statenet/stateui';
import { BrowserPreview, SharedChromium } from '@punyts/stateui-mcp';
import type { StateUiLibrary } from '@punyts/statenet/stateui';
import { assertMigrated, PgAuthorityKeys, PgNamespaceWorkspaces, PgOwnerStore, recordReader, recordWriter } from '@punyts/statenet-pg';
import type { Database, NamespaceReader, RecordWriter } from '@punyts/statenet-pg';
import {
    Accounts,
    Admin,
    AdminList,
    AgentTokens,
    Budgets,
    Connections,
    Credits,
    DeviceLinks,
    Feedback,
    Grants,
    OrgDomains,
    OrgLifecycle,
    OrgPolicies,
    OrgLibrary,
    Orgs,
    OrgSaml,
    OrgScim,
    OrgSso,
    PackLicences,
    SamlSignIn,
    ScimDirectory,
    Sessions,
    ShareAnswers,
    SignInRules,
    Stamps,
    Parties
} from '@punyts/statenet/edge';
import { Chats, databaseExclusive, HookInbox, OwnerKeys, pgRetentionRows, pgWorkspaceRows } from '@punyts/statenet-pg/edge';
import { PgEdgeRecordStorage } from '@punyts/statenet-pg';
import { PgJobStore } from '@punyts/statenet-pg/edge';
import { PgNoticeStore } from '@punyts/statenet-pg/edge';
import { PgDataChangeLog } from '@punyts/statenet-pg/edge';
import { STATEUI_WORKSPACE_EXPORTS, STATEUI_WORKSPACE_TABLES } from '@punyts/stateui-pg';
import { CatalogEmbeddings, embeddingSources, EmbeddingIndex, KnowledgeIndex, knowledgeTool, listenToPartChanges, RecordSimilarity, Search, SIMILAR_PROCEDURE, similarProcedure, similarTool, workspaceSaves } from '@punyts/stateui-pg';
import type { Embedder, KnowledgeChunk, KnowledgeCorpus } from '@punyts/stateui-pg';
import { pgEdgeStores } from './edgeStores.js';
import { chromiumPrinter } from './print/chromiumPrinter.js';
import { ALL_MIGRATIONS } from './storage/db.js';
import { ensureSystemOwners } from './storage/systemOwners.js';
import { pgWorkspaceStorage } from './storage/workspace/workspaceStorage.js';

const requireJson = createRequire(import.meta.url);
let library: StateUiLibrary | undefined;

/** `@punyts/stateui-components` as the server builds apps with it, read once per process */
export function componentLibrary(): StateUiLibrary {
    library ??= readStateUiLibrary(components, (file) => requireJson(`@punyts/stateui-components/${file}`));
    return library;
}

/** The agent's headless browsers: one Chromium for the server, a context per workspace signed in as its agent, closed when idle */
export function chromiumAgentBrowsers(): AgentBrowsers {
    const chromium = new SharedChromium();
    return {
        browser: (workspaceId, hub, pageUrl, signIn) =>
            new BrowserPreview(hub, pageUrl, {
                pages: chromium.source(workspaceId, async (context) => {
                    await context.addCookies([{ ...signIn(), httpOnly: true, sameSite: 'Strict' }]);
                })
            }),
        // PDFs of documents and slide decks, printed in the same engine and each workspace's context
        printer: chromiumPrinter(chromium),
        close: () => chromium.close()
    };
}

export interface PgEdgeBackendOptions {
    /**
     * Makes the vectors of semantic search (apps and parts, the agent's recall of earlier chats), such as
     * `localEmbedder()`; without one there is no semantic search and nothing is queued to embed
     */
    readonly embedder?: Embedder;
    /** How often the embedding worker looks for work; default 2 s */
    readonly embedEveryMs?: number;
    readonly report?: (message: string, fields: Record<string, unknown>) => void;
    /** The agent's headless browsers (stateui-mcp's Chromium); absent, the agent has no preview tools */
    readonly agentBrowsers?: AgentBrowsers;
    /**
     * Where bytes no one read for 90 days are kept (docs/design/statenet-media.md, R5), each owner in a folder of its
     * own; absent, every byte stays in Postgres
     */
    readonly coldBytesDir?: string;
    /** False in a host task: the servers sweep the workspaces' bytes, and a sweep of a large org reads every namespace */
    readonly byteSweeps?: false;
    /**
     * The record (docs/design/statenet-persistence.md): where every namespace of people's state and the contents of
     * byte values are kept, a folder per workspace. An S3 bucket (`bucketObjects`) hosted, a folder
     * (`createFileObjectStore`) on one machine
     */
    readonly record: ObjectStore;
    /** False writes people's state through to the record before a save is answered (`RecordWriterOptions.writeBehind`); true by default */
    readonly writeBehind?: boolean;
    /**
     * The product's knowledge corpus (`readKnowledgeCorpus(<product>/knowledge)`, docs/design/magnetic-knowledge.md):
     * with an embedder, the agent gets `knowledge_search` over it and the guide's topics
     */
    readonly knowledge?: KnowledgeCorpus;
}

/**
 * The guide's topics as knowledge passages, so a question about building finds the topic to read. A topic's own
 * text is given without the catalog's index and presets, which ui_guide adds; the start topic only repeats the server
 * instructions, so it is left out
 */
export function guideKnowledge(): KnowledgeChunk[] {
    return GUIDE_TOPICS.filter((topic) => topic.name !== GUIDE_FALLBACK_TOPIC).map((topic) => ({
        id: `guide/${topic.name}`,
        kind: 'guide',
        source: 'guide',
        title: `Guide topic ${topic.name}: read it before ${topic.when} (ui_guide { topic: "${topic.name}" })`,
        text: topic.text({ index: [], presets: [] })
    }));
}

/**
 * The browser edge's backend over one Postgres database: statenet-pg's stores and node storage, StateUI's workspace
 * tables, search over the embeddings when there is an embedder, and the component library
 */
export interface PgEdgeBackend extends EdgeBackend {
    /** The embedding index and record similarity of the search the server made; absent before or without one */
    readonly embeddings: { readonly index: EmbeddingIndex; readonly similarity: RecordSimilarity } | undefined;
}

/** S3 byte objects for `<bucket>` or `<bucket>/<prefix>`, in the region the machine's AWS settings give */
export const bucketObjects = (bucket: string, region?: string): ObjectStore => {
    const [name, ...rest] = bucket.split('/');
    return createS3ObjectStore({ bucket: name as string, ...(region !== undefined && { region }), ...(rest.length > 0 && { prefix: `${rest.join('/').replace(/\/$/, '')}/` }) });
};

export function pgEdgeBackend(db: Database, options: PgEdgeBackendOptions): PgEdgeBackend {
    const { embedder } = options;
    // one cold store for every workspace: its owners keep folders of their own
    const coldBytes = options.coldBytesDir === undefined ? undefined : createFileByteStore(options.coldBytesDir);
    const objectStore = options.record;
    const embed = embedder !== undefined;
    /** The record writer of an aggregate in this process (a server without relays), made once */
    let writer: RecordWriter | undefined;
    const reader = recordReader(db, objectStore);
    /**
     * A namespace as the record holds it: through this process's writer when it has one, so a save it answered is read
     * at once, else from the bucket (a server in a mesh reads what the aggregate wrote; the edge's records are written
     * through, the rest may be a second behind)
     */
    const record: NamespaceReader = { load: (address) => (writer?.storage ?? reader).load(address) };
    let embeddings: PgEdgeBackend['embeddings'];
    /** One holder at a time per key across the servers of the database: the edge's and the knowledge load's */
    const exclusive = databaseExclusive(db);
    return {
        get embeddings() {
            return embeddings;
        },
        assertReady: async () => {
            await assertMigrated(db, ALL_MIGRATIONS);
            await ensureSystemOwners(db);
        },
        stores: (context): EdgeStores => {
            const { records, numbers } = context;
            const access = pgEdgeStores(db, records, numbers, record, objectStore);
            const { permissions } = access;
            const orgs = new Orgs(records, permissions);
            const policies = new OrgPolicies(records, context.models, context.removeState, pgRetentionRows(db));
            const domains = new OrgDomains(records, orgs, context.resolveTxt);
            const scimDirectory = new ScimDirectory(records, domains, permissions);
            return {
                ...access,
                accounts: new Accounts(records),
                sessions: new Sessions(records),
                deviceLinks: new DeviceLinks(records),
                agentTokens: new AgentTokens(records),
                admins: new AdminList(records, context.admins),
                admin: new Admin(records),
                feedback: new Feedback(records),
                credits: new Credits(records),
                packLicences: new PackLicences(records),
                budgets: new Budgets(records, context.budgets),
                chats: new Chats(db, { embed }),
                hookInbox: new HookInbox(db),
                keys: new OwnerKeys(db, context.box, objectStore),
                stamps: new Stamps(records),
                parties: new Parties(records),
                grants: new Grants(records, numbers),
                shareAnswers: new ShareAnswers(records, permissions),
                connections: new Connections(records, context.box, context.connectionGuard),
                orgs,
                domains,
                policies,
                library: new OrgLibrary(records),
                logicJobs: new PgJobStore(db),
                // the notices apps send, their badges, delivery preferences and push subscriptions (G5)
                notices: new PgNoticeStore(db),
                // the datasets' change logs (G8)
                dataChanges: new PgDataChangeLog(db),
                sso: new OrgSso(records, orgs, context.box),
                saml: new OrgSaml(records, orgs, context.connectionGuard),
                samlSignIn: new SamlSignIn(records, context.origin),
                scim: new OrgScim(records, orgs),
                scimDirectory,
                signInRules: new SignInRules(records, domains, policies, scimDirectory),
                lifecycle: new OrgLifecycle(records, permissions, pgWorkspaceRows(db, record, { workspaceTables: STATEUI_WORKSPACE_TABLES, workspaceExports: STATEUI_WORKSPACE_EXPORTS }))
            };
        },
        records: new PgEdgeRecordStorage(db, record, objectStore),
        exclusive,
        owners: new PgOwnerStore(db),
        node: {
            authorityKeys: (box) => new PgAuthorityKeys(db, box, objectStore),
            namespaces: new PgNamespaceWorkspaces(db),
            aggregateStorage: (announceAs) => {
                if (writer === undefined) {
                    writer = recordWriter(db, objectStore, { node: announceAs, ...(options.writeBehind !== undefined && { writeBehind: options.writeBehind }), readModels: workspaceSaves({ embedParts: embed, embedRecords: embed, announceAs, record }) });
                    // a save the record took and the index missed (a crash between them) is indexed now
                    writer.catchUp().catch((error: unknown) => options.report?.('The record index did not catch up', { reason: error instanceof Error ? error.message : String(error) }));
                }
                return writer.storage;
            },
            partChanges: (source, listener, onResync) => listenToPartChanges(db, source, listener, { onResync })
        },
        workspaceStorage: (workspaceId, storage) => pgWorkspaceStorage(db, workspaceId, { ...storage, record, objectStore, ...(coldBytes !== undefined && { coldBytes }), ...(options.byteSweeps === false && { sweeps: false }) }),
        ...(embedder !== undefined && {
            search: (access, owners): EdgeSearch => {
                const index = new EmbeddingIndex(db, embedder, embeddingSources(record), { ...(options.report !== undefined && { report: options.report }) });
                const search = new Search(db, index, access);
                /** The records of an app's data binding by meaning: logic's `similar` call and the agent's `data_similar` */
                const similarity = new RecordSimilarity(index, owners);
                embeddings = { index, similarity };
                /** The product's knowledge and the guide, loaded in the background from `start`; a search waits for it */
                const knowledge = options.knowledge === undefined ? undefined : new KnowledgeIndex(
                              db,
                              embedder,
                              { chunks: [...options.knowledge.chunks, ...guideKnowledge()], vectors: options.knowledge.vectors },
                              { exclusive: (work) => exclusive('knowledge', work) }
                          );
                return {
                    apps: (userId, query) => search.apps(userId, query),
                    tools: (userId, workspaceId, parts) => [
                        ...search.tools(userId, workspaceId),
                        similarTool(similarity, userId, workspaceId, parts),
                        ...(knowledge === undefined ? [] : [knowledgeTool(knowledge)])
                    ],
                    procedures: (workspaceId, parts) => ({ [SIMILAR_PROCEDURE]: similarProcedure(similarity, workspaceId, parts) }),
                    catalogMeanings: new CatalogEmbeddings(db, embedder),
                    start: () => {
                        index.start(options.embedEveryMs);
                        knowledge?.ensure().catch((error: unknown) => options.report?.('Knowledge not loaded', { reason: error instanceof Error ? error.message : String(error) }));
                    },
                    stop: () => index.stop()
                };
            }
        }),
        components: componentLibrary(),
        ...(options.agentBrowsers !== undefined && { agentBrowsers: options.agentBrowsers })
    };
}

export interface PgEdgeOptions extends Omit<EdgeOptions, 'backend'>, Omit<PgEdgeBackendOptions, 'report' | 'agentBrowsers' | 'record'> {
    /** The record (`PgEdgeBackendOptions.record`); a record in memory when absent, for tests: the CLI always gives one */
    readonly record?: ObjectStore;
    /** The database, migrated (`migrate(db, ALL_MIGRATIONS)`); the server does not close it */
    readonly database: Database;
}

export interface RunningPgEdge extends RunningEdge {
    /** The database the server was given */
    readonly database: Database;
    /** The record the server writes and reads people's state in */
    readonly record: ObjectStore;
    /** The embedding index of search; absent without an embedder */
    readonly index: EmbeddingIndex | undefined;
    /** The records of a data binding by meaning; absent without an embedder */
    readonly similarity: RecordSimilarity | undefined;
}

/** The edge's agent options with Magnetic's agent (magnetic-agent) unless they make another */
export function withMagneticAgent(agent: EdgeAgentOptions | undefined): EdgeAgentOptions {
    return { make: magneticAgent(), ...agent };
}

/** The edge's market options with Magnetic's market (magnetic-market) and its pages unless they give another */
export function withMagneticMarket(market: EdgeMarketOptions | undefined): EdgeMarketOptions {
    return { make: magneticMarket, seed: MARKET_SEED_DIR, ...market };
}

/** Starts the browser edge over a Postgres database (`pgEdgeBackend`), with Magnetic's agent and market */
export async function startPgEdge(options: PgEdgeOptions): Promise<RunningPgEdge> {
    const { database, embedder, embedEveryMs, coldBytesDir, byteSweeps, knowledge, ...edge } = options;
    const record = options.record ?? memoryObjectStore();
    // The agent's own Chromium only when it has one and no test gives it a browser
    const agentBrowsers = options.agentBrowser === true && options.browser === undefined ? chromiumAgentBrowsers() : undefined;
    const backend = pgEdgeBackend(database, {
        ...(embedder !== undefined && { embedder }),
        ...(embedEveryMs !== undefined && { embedEveryMs }),
        ...(agentBrowsers !== undefined && { agentBrowsers }),
        ...(coldBytesDir !== undefined && { coldBytesDir }),
        ...(byteSweeps === false && { byteSweeps }),
        record,
        ...(options.writeBehind !== undefined && { writeBehind: options.writeBehind }),
        ...(knowledge !== undefined && { knowledge }),
        report: (message, fields) => options.report.info(message, fields)
    });
    try {
        return { ...(await startEdge({ ...edge, agent: withMagneticAgent(edge.agent), market: withMagneticMarket(edge.market), backend })), database, record, index: backend.embeddings?.index, similarity: backend.embeddings?.similarity };
    } catch (error) {
        // A start that failed leaves no browser or embedding worker running
        await backend.embeddings?.index.stop().catch(() => undefined);
        await agentBrowsers?.close().catch(() => undefined);
        throw error;
    }
}
