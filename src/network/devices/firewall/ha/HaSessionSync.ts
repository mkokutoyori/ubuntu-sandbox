import { makeFlowKey, type FlowKey } from '../session/FlowKey';
import type { FirewallSession } from '../session/SessionTable';
import { IP_PROTO_ICMP, IP_PROTO_ICMPV6, IP_PROTO_UDP } from '../../../core/types';
import type { HaSyncedSession, VdomSessions } from './HaTypes';

const CONNECTIONLESS: ReadonlySet<number> = new Set([IP_PROTO_UDP, IP_PROTO_ICMP, IP_PROTO_ICMPV6]);
const DELAYED_PICKUP_AGE_MS = 30_000;

export interface SessionPickup {
  readonly pickupConnectionless: boolean;
  readonly pickupDelayed: boolean;
}

export function exportSessions(tables: readonly VdomSessions[], pickup: SessionPickup, now: number): readonly HaSyncedSession[] {
  const isPickedUp = (session: FirewallSession): boolean =>
    (pickup.pickupConnectionless || !CONNECTIONLESS.has(session.c2s.protocol))
    && (!pickup.pickupDelayed || now - session.createdAt > DELAYED_PICKUP_AGE_MS);
  return tables.flatMap(({ vdom, table }) => table.view().all().filter(isPickedUp).map(session => ({
    vdom,
    key: keyText(session.c2s),
    ingressZone: session.ingressZone,
    egressZone: session.egressZone,
    ingressInterface: session.ingressInterface,
    egressInterface: session.egressInterface,
    timeoutSec: session.timeoutSec,
    policyId: session.policyId,
  })));
}

export function importSessions(
  tables: readonly VdomSessions[], sessions: readonly HaSyncedSession[],
): void {
  for (const synced of sessions) {
    const table = tables.find(({ vdom }) => vdom === synced.vdom)?.table;
    const key = parseKey(synced.key);
    if (!table || !key || table.lookup(key)) continue;

    table.install(key, {
      ingressZone: synced.ingressZone,
      egressZone: synced.egressZone,
      ingressInterface: synced.ingressInterface,
      egressInterface: synced.egressInterface,
      timeoutSec: synced.timeoutSec,
      policyId: synced.policyId,
    });
  }
}

function keyText(key: FlowKey): string {
  return [key.protocol, key.sourceIP, key.sourcePort, key.destIP, key.destPort].join('|');
}

function parseKey(text: string): FlowKey | null {
  const parts = text.split('|');
  if (parts.length !== 5) return null;

  return makeFlowKey(
    parts[1], Number.parseInt(parts[2], 10),
    parts[3], Number.parseInt(parts[4], 10),
    Number.parseInt(parts[0], 10));
}
