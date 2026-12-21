import { randomUUID } from 'node:crypto';
import type { Database } from '@punyts/statenet-pg';

/**
 * Gives a person agent use for their own apps, as an admin's gift would, once per person: a second call for them adds
 * nothing. No one has any until they buy it or are given it (docs/design/agent-use.md)
 */
export async function giveCredit(database: Database, userId: string, dollars = 100): Promise<void> {
    await database.query(
        "INSERT INTO agent_credit (id, user_id, kind, dollars, provider, provider_ref, note) VALUES ($1, $2, 'gift', $3, 'admin', $4, 'test') ON CONFLICT (provider_ref) DO NOTHING",
        [randomUUID(), userId, dollars, `test:${userId}`]
    );
}
