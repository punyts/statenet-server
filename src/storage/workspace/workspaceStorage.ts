import { isAppId, NamespaceUiInstanceRepository, userStateAddress } from '@punyts/statenet/stateui';
import type { AppFolderStore, OwnerNames, ServicesStorage } from '@punyts/statenet/stateui';
import type { WorkspaceNamespaces } from '@punyts/statenet/node';
import { PgByteStore, readRecordJson } from '@punyts/statenet-pg';
import { TieredByteStore } from '@punyts/state-sync/authority';
import type { ObjectStore, ByteStore } from '@punyts/state-sync/authority';
import type { Database, NamespaceReader } from '@punyts/statenet-pg';
import { PgReleasedBodies, releaseKey } from '@punyts/stateui-pg';
import { PgUiErrorLog } from './PgUiErrorLog.js';
import { lockKey, workspaceDb } from './WorkspaceDb.js';
import type { WorkspaceDb } from './WorkspaceDb.js';

/** How many namespaces the byte collection reads from the record at once */
const STATE_READS = 32;

export interface PgWorkspaceStorageOptions {
    /**
     * Where the workspace's namespaces are saved: its parts, the part index, its datasets and every person's instances
     * (`StateWriter.forWorkspace`, the way to the aggregate, which keeps the `part` read model with each save)
     */
    readonly namespaces: WorkspaceNamespaces;
    /** The names owners go by in the addresses of their state (their numbers); their ids by default */
    readonly owners?: OwnerNames;
    /** The owner epoch this server holds an instance's address under */
    readonly epochOf?: (address: string) => number | undefined;
    /** The cold tier under the warm byte store (docs/design/statenet-media.md, R5); absent, every byte stays warm */
    readonly coldBytes?: ByteStore;
    /** False where the servers sweep the bytes and this process does not (a host task) */
    readonly sweeps?: false;
    /** The record's object store: the contents of byte values, released bodies, dataset settings */
    readonly objectStore: ObjectStore;
    /** Where the workspace's namespaces are read whole, for the byte collection: the record */
    readonly record: NamespaceReader;
}

/** What an app keeps beside its part: its preview errors; removed with the app (its bytes go with the collection) */
class PgAppFolderStore implements AppFolderStore {
    constructor(private readonly db: WorkspaceDb) {}

    async remove(appId: string): Promise<void> {
        if (!isAppId(appId)) return;
        const app = appId.toLowerCase();
        await this.db.transaction(async (tx) => {
            await lockKey(tx, `errors:${this.db.workspaceId}:${app}`);
            await tx.query('DELETE FROM preview_error WHERE workspace_id = $1 AND app_id = $2', [this.db.workspaceId, app]);
        });
    }
}

/**
 * One workspace's storage in Postgres, for `createServices({ storage })`: its namespaces (parts, datasets, instances)
 * through the aggregate, the bodies of released versions (`part_release`, the library's read by every workspace), the owner's warm byte store (byte values, `stream` and `stream_chunk`), preview errors, and what goes
 * with an app when it is deleted.
 * Every table adapter is made for this workspace and sets it on each transaction, so row-level security shows nothing
 * of any other
 */
export function pgWorkspaceStorage(db: Database, workspaceId: string, options: PgWorkspaceStorageOptions): ServicesStorage {
    const workspace = workspaceDb(db, workspaceId);
    // the record's index lists what the workspace holds and the revision each is saved at, so the part index is
    // rebuilt from it loading only the parts it lacks (a derive lost when a server stopped between a part and its entry)
    const namespaces: ServicesStorage['namespaces'] & WorkspaceNamespaces = {
        ...options.namespaces,
        heads: async (prefix) =>
            new Map(
                (
                    await db.transaction(
                        async (tx) => (await tx.query<{ address: string; revision: string | number }>('SELECT address, revision FROM namespace_head WHERE workspace_id = $1 AND starts_with(address, $2)', [workspaceId, prefix])).rows,
                        { workspaceIds: [workspaceId] }
                    )
                ).map((row) => [row.address, Number(row.revision)])
            )
    };
    return {
        namespaces,
        instances: (person) => new NamespaceUiInstanceRepository(namespaces, (appId) => userStateAddress(person, appId, options.owners), options.epochOf),
        // Every value of the workspace that can hold a byte reference, as the collection counts them: each namespace the
        // index lists, whole from the record (its state, pending requests, undo history and log), and released part
        // bodies (a library's earlier release keeps the bytes it named while readers link to it)
        bytes: {
            store: ((warm) => (options.coldBytes === undefined ? warm : new TieredByteStore(warm, options.coldBytes)))(new PgByteStore(db, workspaceId, Date.now, options.objectStore)),
            ...(options.sweeps === false && { sweeps: false as const }),
            states: async () => {
                const { addresses, released } = await db.transaction(
                    async (tx) => ({
                        addresses: (await tx.query<{ address: string }>('SELECT address FROM namespace_head WHERE workspace_id = $1', [workspaceId])).rows.map((row) => row.address),
                        // the newest bodies are here; an older version's is in the record
                        released: (await tx.query<{ kind: string; id: string; version: string; body: unknown }>("SELECT kind, id::text, version, body FROM part_release WHERE workspace_id = $1 AND (body IS NULL OR body::text LIKE '%\"@bytes\"%')", [workspaceId])).rows
                    }),
                    { workspaceIds: [workspaceId] }
                );
                // read STATE_READS at a time: one at a time, an org of 30,000 parts took 12 minutes from the record
                const namespaces: unknown[] = [];
                let next = 0;
                const reader = async (): Promise<void> => {
                    while (next < addresses.length) {
                        const stored = await options.record.load(addresses[next++] as string);
                        if (stored !== undefined) namespaces.push(stored);
                    }
                };
                await Promise.all(Array.from({ length: STATE_READS }, reader));
                for (const row of released) namespaces.push(row.body ?? (await readRecordJson(options.objectStore, releaseKey(workspaceId, row.kind, row.id, row.version))));
                return namespaces;
            }
        },
        releases: new PgReleasedBodies(db, options.objectStore),
        errorLog: new PgUiErrorLog(workspace),
        appFolders: new PgAppFolderStore(workspace),
        // Every person's instance of a deleted app and the owner's test run, each namespace whole, at its head's epoch
        removeApp: async (appId) => {
            if (!isAppId(appId)) return;
            const heads = await db.transaction(
                async (tx) =>
                    (
                        await tx.query<{ address: string; epoch: string | number }>(
                            "SELECT address, epoch FROM namespace_head WHERE workspace_id = $1 AND address IN (split_part(address, '/', 1) || '/instance/' || $2, split_part(address, '/', 1) || '/instance/' || $2 || '.test') ORDER BY address",
                            [workspaceId, appId.toLowerCase()]
                        )
                    ).rows,
                { workspaceIds: [workspaceId] }
            );
            for (const head of heads) await namespaces.remove(head.address, Number(head.epoch));
        }
    };
}
