import { memoryObjectStore } from '@punyts/state-sync/authority';
import { collection, recordAt, set, startEdge } from '@punyts/statenet/edge';
import type { PreviewBrowser } from '@punyts/statenet/stateui';
import type { AccountRecord, EdgeRecords, OrgRole } from '@punyts/statenet/edge';
import type { JsonValue } from '@punyts/state-sync';
import { chromiumAgentBrowsers, pgEdgeBackend, withMagneticAgent, withMagneticMarket } from '../backend.js';
import type { PgEdgeOptions, RunningPgEdge } from '../backend.js';

/** A started edge with its records, so a test can set up what no route makes (a date, an unverified email) */
export interface TestEdge extends RunningPgEdge {
    /** The edge's records, written through the server's node as its stores write them */
    readonly records: EdgeRecords;
}

/**
 * Starts the edge as `startPgEdge` does, keeping the records its stores were built over. Mirror a change to
 * `startPgEdge` here
 */
export async function startTestEdge(options: PgEdgeOptions): Promise<TestEdge> {
    const { database, embedder, embedEveryMs, coldBytesDir, knowledge, ...edge } = options;
    const record = options.record ?? memoryObjectStore();
    const agentBrowsers = options.agentBrowser === true && options.browser === undefined ? chromiumAgentBrowsers() : undefined;
    const backend = pgEdgeBackend(database, {
        ...(embedder !== undefined && { embedder }),
        ...(embedEveryMs !== undefined && { embedEveryMs }),
        ...(agentBrowsers !== undefined && { agentBrowsers }),
        ...(coldBytesDir !== undefined && { coldBytesDir }),
        record,
        // a test reads the index straight after a save: people's state is written through unless the test asks otherwise
        writeBehind: options.writeBehind ?? false,
        ...(knowledge !== undefined && { knowledge }),
        report: (message, fields) => options.report.info(message, fields)
    });
    let records: EdgeRecords | undefined;
    const stores = backend.stores.bind(backend);
    try {
        const running = await startEdge({
            ...edge,
            agent: withMagneticAgent(edge.agent),
            market: withMagneticMarket(edge.market),
            // the backend as it is (its embeddings are a getter), but keeping the records its stores get
            backend: Object.assign(Object.create(backend) as typeof backend, {
                stores: (context: Parameters<typeof stores>[0]) => {
                    records = context.records;
                    return stores(context);
                }
            })
        });
        if (records === undefined) throw new Error('The edge built no stores');
        return { ...running, database, record, index: backend.embeddings?.index, similarity: backend.embeddings?.similarity, records };
    } catch (error) {
        await backend.embeddings?.index.stop().catch(() => undefined);
        await agentBrowsers?.close().catch(() => undefined);
        throw error;
    }
}

/** The fields of a person's account a test changes; `email: undefined` removes the email */
export type AccountChange = Partial<Pick<AccountRecord, 'name' | 'email' | 'emailVerified' | 'createdAt'>>;

/** Changes a person's account, as an update of `app_user` did */
export async function editAccount(edge: { readonly records: EdgeRecords }, userId: string, change: AccountChange): Promise<void> {
    await edge.records.change(userId, (records) => {
        const account = recordAt(records, 'account') as unknown as AccountRecord | undefined;
        if (account === undefined) throw new Error('No such person');
        const next = JSON.parse(JSON.stringify({ ...account, ...change })) as JsonValue;
        return { writes: [set(next, 'account')], result: undefined };
    });
}

/** Makes a person a member of an org with a role, or changes their role, as a row of `org_member` did */
export async function setMember(edge: { readonly records: EdgeRecords }, orgId: string, userId: string, role: OrgRole): Promise<void> {
    await edge.records.change(orgId, (records) => {
        const current = collection(records, 'members')[userId];
        return { writes: [set({ role, joinedAt: typeof current?.['joinedAt'] === 'string' ? current['joinedAt'] : new Date().toISOString() }, 'members', userId)], result: undefined };
    });
}

/** No headless browser, for tests that never preview */
export const NO_BROWSER: PreviewBrowser = {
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

/** A person's account as their records keep it, as a row of `app_user` was read */
export async function accountOf(edge: { readonly records: EdgeRecords }, userId: string): Promise<AccountRecord | undefined> {
    return recordAt(await edge.records.read(userId), 'account') as unknown as AccountRecord | undefined;
}

/** A person's sign-in identities, as rows of `identity` were read */
export async function identitiesOf(edge: { readonly records: EdgeRecords }, userId: string): Promise<Array<{ provider: string; subject: string; orgId?: string }>> {
    return Object.values(collection(await edge.records.read(userId), 'identities')).map((identity) => ({
        provider: String(identity['provider']),
        subject: String(identity['subject']),
        ...(typeof identity['orgId'] === 'string' && { orgId: identity['orgId'] })
    }));
}
