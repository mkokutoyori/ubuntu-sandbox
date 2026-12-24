import { IP_PROTO_TCP } from '@/network/core/types';
import type { FirewallSession, SessionTable } from '../session/SessionTable';

export const NAF_INTERFACE_PREFIX = 'naf.';

export function nafInterface(vdom: string): string { return `${NAF_INTERFACE_PREFIX}${vdom}`; }

export function isNafInterface(iface: string): boolean { return iface.startsWith(NAF_INTERFACE_PREFIX); }

export function vdomOfNaf(iface: string): string { return iface.slice(NAF_INTERFACE_PREFIX.length); }

export function linkCrossFamily(client: FirewallSession, server: FirewallSession, pool: string, release: () => void): void {
  server.crossFamily = { leg: 2, peer: client, pool, release };
  client.crossFamily = { leg: 1, peer: server, pool, release };
}

export function closeCrossFamily(sessions: SessionTable, session: FirewallSession): void {
  const link = session.crossFamily;
  if (link === undefined) return;
  session.crossFamily = undefined;
  link.peer.crossFamily = undefined;
  link.release();
  sessions.close(link.peer, session.closeReason ?? 'clear');
}

export function mirrorTcpState(sessions: SessionTable, client: FirewallSession, server: FirewallSession): void {
  if (server.c2s.protocol !== IP_PROTO_TCP) return;
  server.tcpState = client.tcpState;
  if (server.timeoutSec !== client.timeoutSec) sessions.setTimeout(server, client.timeoutSec);
}
