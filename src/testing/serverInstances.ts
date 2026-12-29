import { NamespaceUiInstanceRepository, userStateAddress } from '@punyts/statenet/stateui';
import type { OwnerNames, UiInstanceRepository } from '@punyts/statenet/stateui';
import { testRecord } from '@punyts/statenet-pg/testing';
import type { RunningPgEdge } from '../backend.js';

/**
 * One person's instances in a workspace's apps, written straight to a running server's record and indexed (a test's
 * arrangement), past the owner node: for an instance the server does not hold yet
 */
export function serverInstances(server: Pick<RunningPgEdge, 'database' | 'record'>, workspaceId: string, person: string, owners?: OwnerNames): UiInstanceRepository {
    return new NamespaceUiInstanceRepository(testRecord(server.database, () => workspaceId, undefined, server.record), (appId) => userStateAddress(person, appId, owners));
}
