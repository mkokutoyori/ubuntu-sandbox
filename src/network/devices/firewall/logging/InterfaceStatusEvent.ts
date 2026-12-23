import type { FirewallLogDraft } from './FirewallLogStore';

const INTERFACE_STATUS_LOGID = '0100020099';

export function interfaceStatusDraft(at: number, iface: string, up: boolean): FirewallLogDraft {
  return {
    at, type: 'event', subtype: 'system', level: 'warning', id: INTERFACE_STATUS_LOGID,
    fields: {
      logdesc: 'Interface status changed',
      action: 'interface-stat-change',
      status: up ? 'UP' : 'DOWN',
      msg: `Link monitor: Interface ${iface} was turned ${up ? 'up' : 'down'}`,
    },
  };
}
