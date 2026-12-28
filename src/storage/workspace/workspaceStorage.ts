import { isAppId, NamespaceUiInstanceRepository, userStateAddress } from '@punyts/statenet/stateui';
import type { AppFolderStore, OwnerNames, ServicesStorage } from '@punyts/statenet/stateui';
import type { WorkspaceNamespaces } from '@punyts/statenet/node';
import { PgByteStore } from '@punyts/statenet-pg';
import { TieredByteStore } from '@punyts/state-sync/authority';
import type { ByteObjects, ByteStore } from '@punyts/state-sync/authority';
import type { Database } from '@punyts/statenet-pg';
import { PgReleasedBodies } from '@punyts/stateui-pg';
import { PgUiErrorLog } from './PgUiErrorLog.js';
import { lockKey, workspaceDb } from './WorkspaceDb.js';
import type { WorkspaceDb } from './WorkspaceDb.js';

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
    /** Where the contents of byte values are kept instead of `stream_chunk`, such as an S3 bucket */
    readonly byteObjects?: ByteObjects;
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
    const namespaces = options.namespaces;
    return {
        namespaces,
        instances: (person) => new NamespaceUiInstanceRepository(namespaces, (appId) => userStateAddress(person, appId, options.owners), options.epochOf),
        // Every value of the workspace that can hold a byte reference, as the collection counts them: its state rows,
        // pending requests, undo history, logged changes and released part bodies (a library's earlier release keeps
        // the bytes it named while readers link to it)
        bytes: {
            store: ((warm) => (options.coldBytes === undefined ? warm : new TieredByteStore(warm, options.coldBytes)))(new PgByteStore(db, workspaceId, Date.now, options.byteObjects)),
            states: () =>
                db.transaction(
                    async (tx) => {
                        const nodes = await tx.query<{ value: unknown }>('SELECT value FROM state_node WHERE workspace_id = $1 AND value IS NOT NULL', [workspaceId]);
                        const heads = await tx.query<{ requests: unknown; history: unknown }>("SELECT requests, history FROM namespace_head WHERE workspace_id = $1 AND (requests::text <> '[]' OR history::text <> '[]')", [workspaceId]);
                        const logged = await tx.query<{ value: unknown }>("SELECT value FROM state_change WHERE workspace_id = $1 AND value::text LIKE '%\"@bytes\"%'", [workspaceId]);
                        const released = await tx.query<{ body: unknown }>("SELECT body FROM part_release WHERE workspace_id = $1 AND body::text LIKE '%\"@bytes\"%'", [workspaceId]);
                        return [...nodes.rows.map((row) => row.value), ...heads.rows.flatMap((row) => [row.requests, row.history]), ...logged.rows.map((row) => row.value), ...released.rows.map((row) => row.body)];
                    },
                    { workspaceIds: [workspaceId] }
                )
        },
        releases: new PgReleasedBodies(db),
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
