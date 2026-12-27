import type { OSPFInterface } from '../../../ospf/types';

export type FortiOspfRole = 'DR' | 'Backup' | 'DROther' | ' -';

export function ospfNeighborRole(iface: Pick<OSPFInterface, 'networkType' | 'dr' | 'bdr'>, designation: string): FortiOspfRole {
  if (iface.networkType !== 'broadcast' && iface.networkType !== 'nbma') return ' -';
  if (designation === iface.dr) return 'DR';
  return designation === iface.bdr ? 'Backup' : 'DROther';
}

export const deadInMs = (iface: Pick<OSPFInterface, 'deadInterval'>, lastHelloMs: number, nowMs: number): number =>
  Math.max(0, iface.deadInterval * 1000 - (nowMs - lastHelloMs));
