import type { FirewallLogDraft } from './FirewallLogStore';
import type { BgpErrorCode } from '../../../bgp/messages';

export const BGP_NEIGHBOR_STATUS_LOGID = '0103020300';

export type BgpNeighborChange = 'Up' | `Down${string}`;

const DOWN_REASONS: Readonly<Record<number, string>> = Object.freeze({
  4: 'Hold Timer Expired', 5: 'BGP Notification FSM-ERR', 6: 'BGP Notification CEASE',
});

export function bgpDownCause(interfaceLost: boolean, error: BgpErrorCode): BgpNeighborChange {
  const reason = interfaceLost ? 'Interface Flap' : DOWN_REASONS[error.code];
  return reason === undefined ? 'Down' : `Down ${reason}`;
}

export function bgpNeighborDraft(at: number, neighbor: string, change: BgpNeighborChange): FirewallLogDraft {
  return {
    at, type: 'event', subtype: 'router', level: 'warning', id: BGP_NEIGHBOR_STATUS_LOGID,
    fields: { logdesc: 'BGP neighbor status changed', msg: `BGP: %BGP-5-ADJCHANGE: VRF 0 neighbor ${neighbor} ${change}` },
  };
}
