import type { OSPFInterface, OSPFNeighbor } from '../../../ospf/types';

export type FortiOspfRole = 'DR' | 'Backup' | 'DROther' | ' -';

export function ospfNeighborRole(iface: Pick<OSPFInterface, 'networkType' | 'dr' | 'bdr'>, designation: string): FortiOspfRole {
  if (iface.networkType !== 'broadcast' && iface.networkType !== 'nbma') return ' -';
  if (designation === iface.dr) return 'DR';
  return designation === iface.bdr ? 'Backup' : 'DROther';
}

export interface NeighborDeadTime {
  readonly deadInMs: number;
  readonly inGracePeriod: boolean;
}

export function deadTimeOf(
  iface: Pick<OSPFInterface, 'deadInterval'>, neighbor: Pick<OSPFNeighbor, 'lastHelloReceived' | 'helping'>, nowMs: number,
): NeighborDeadTime {
  const dueAt = neighbor.helping?.endsAt ?? neighbor.lastHelloReceived + iface.deadInterval * 1000;
  return { deadInMs: Math.max(0, dueAt - nowMs), inGracePeriod: neighbor.helping !== undefined };
}
