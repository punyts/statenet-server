import type { Database } from '@punyts/statenet-pg';
import { SYSTEM_OWNERS } from '@punyts/statenet/edge';

/**
 * Makes every owner that is nobody's account known to the database (`statenet_system_owner`): the system owner, the
 * seed owners and Magnetic's pages, as statenet's `SYSTEM_OWNERS` lists them. A row already there is left as it is,
 * so a database migrated before a seed owner was added gets it at the next start, with no migration
 */
export async function ensureSystemOwners(db: Database): Promise<void> {
    await db.query(
        'INSERT INTO statenet_system_owner (id, name, owner_number) SELECT * FROM unnest($1::uuid[], $2::text[], $3::bigint[]) ON CONFLICT DO NOTHING',
        [SYSTEM_OWNERS.map((owner) => owner.id), SYSTEM_OWNERS.map((owner) => owner.name), SYSTEM_OWNERS.map((owner) => owner.number)]
    );
}
