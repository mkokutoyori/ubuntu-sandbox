import type { FirewallLogDraft } from './FirewallLogStore';

export const OSPF6_NEIGHBOR_STATUS_LOGID = '0103020303';

const MEANING = 'OSPF6 neighbor status changed';

export function ospf6NeighborDraft(at: number): FirewallLogDraft {
  return {
    at, type: 'event', subtype: 'router', level: 'warning', id: OSPF6_NEIGHBOR_STATUS_LOGID,
    fields: { logdesc: MEANING, msg: MEANING },
  };
}
