import type { EdgeRecords, EdgeStores } from '@punyts/statenet/edge';
import { AppMoves, Permissions, StateEdgeDirectory, StateEditorViews, PublishedPages } from '@punyts/statenet/edge';
import type { OwnerNumbers } from '@punyts/statenet/node';
import type { Database, NamespaceReader } from '@punyts/statenet-pg';
import type { ObjectStore } from '@punyts/state-sync/authority';
import { pgAppMoveRows, PgPendingRequests, StateHeads } from '@punyts/statenet-pg/edge';
import { PgDatasetSettings, PgWorkspaceApps, STATEUI_APP_TABLES } from '@punyts/stateui-pg';

/** The stores the edge's own pages and checks read through, besides the ones it builds with their own settings */
export type PgEdgeStores = Pick<EdgeStores, 'permissions' | 'directory' | 'apps' | 'datasetSettings' | 'appMoves' | 'heads' | 'pendingRequests' | 'pages' | 'editorViews'>;

/**
 * The edge's stores: its records as state (docs/design/edge-state.md), and what Postgres indexes (state heads, pending
 * requests, StateUI's workspace tables from @punyts/stateui-pg, an app's rows on its move), reading namespaces from the
 * record and moving an app's bytes in `objects`
 */
export function pgEdgeStores(db: Database, records: EdgeRecords, numbers: OwnerNumbers, record: NamespaceReader, objects: ObjectStore): PgEdgeStores {
    return {
        permissions: new Permissions(records, numbers),
        directory: new StateEdgeDirectory(records, numbers),
        apps: new PgWorkspaceApps(db),
        datasetSettings: new PgDatasetSettings(db, objects),
        appMoves: new AppMoves(records, pgAppMoveRows(db, record, objects, { appTables: STATEUI_APP_TABLES })),
        heads: new StateHeads(db, record),
        pendingRequests: new PgPendingRequests(db),
        pages: new PublishedPages(records),
        editorViews: new StateEditorViews(records)
    };
}
