import type { RunningEdge } from '@punyts/statenet/edge';

/**
 * Gives a person agent use for their own apps, as an admin's gift would, once per person: a second call for them adds
 * nothing. No one has any until they buy it or are given it (docs/design/agent-use.md)
 */
export async function giveCredit(edge: Pick<RunningEdge, 'stores'>, userId: string, dollars = 100): Promise<void> {
    if ((await edge.stores.credits.of(userId)).some((credit) => credit.kind === 'gift')) return;
    await edge.stores.admin.give({ userId, dollars, note: 'test', by: 'test' });
}
