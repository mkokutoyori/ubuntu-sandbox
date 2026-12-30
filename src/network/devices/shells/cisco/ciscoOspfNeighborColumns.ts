import type { OSPFNeighborState, OSPFNetworkType } from '../../../ospf/types';
import { padToWidth } from '../cli/TextTable';

const NEIGHBOR_STATE_LABELS: Readonly<Record<OSPFNeighborState, string>> = {
  Down: 'DOWN',
  Attempt: 'ATTEMPT',
  Init: 'INIT',
  TwoWay: '2WAY',
  ExStart: 'EXSTART',
  Exchange: 'EXCHANGE',
  Loading: 'LOADING',
  Full: 'FULL',
};

export function ospfNeighborStateLabel(state: OSPFNeighborState): string {
  return NEIGHBOR_STATE_LABELS[state];
}

export function ospfNeighborRole(networkType: OSPFNetworkType, isDesignatedRouter: boolean, isBackup: boolean): string {
  if (networkType !== 'broadcast' && networkType !== 'nbma') return '-';
  if (isDesignatedRouter) return 'DR';
  return isBackup ? 'BDR' : 'DROTHER';
}

export function ospfNeighborStateColumn(state: OSPFNeighborState, role: string): string {
  return `${ospfNeighborStateLabel(state)}/${role === '-' ? '  -' : role}`;
}

export function ospfNeighborLine(
  routerId: string, priority: number, stateColumn: string, deadTime: string, thirdColumn: string, iface: string, deadTimeWidth = 12,
): string {
  return `${padToWidth(routerId, 16)}${String(priority).padStart(3)}   ${padToWidth(stateColumn, 16)}${padToWidth(deadTime, deadTimeWidth)}${padToWidth(thirdColumn, 16)}${iface}`;
}

export function ospfIfStateAbbr(state: string): string {
  switch (state) {
    case 'DR': return 'DR';
    case 'Backup': return 'BDR';
    case 'DROther': return 'DROTH';
    case 'PointToPoint': return 'P2P';
    case 'Waiting': return 'WAIT';
    case 'Loopback': return 'LOOP';
    case 'Down': return 'DOWN';
    default: return state.toUpperCase();
  }
}
