import type { FirewallLogDraft } from '../logging/FirewallLogStore';
import type { LinkMonitorStatus } from './LinkMonitor';

export const LINK_MONITOR_LOG_ID = '0100022932';

export function linkMonitorLogDraft(at: number, status: LinkMonitorStatus): FirewallLogDraft {
  const [before, after] = status.alive ? ['dead', 'alive'] : ['alive', 'dead'];
  const { name, srcintf, protocol } = status.config;
  return {
    at, type: 'event', subtype: 'system', level: 'warning', id: LINK_MONITOR_LOG_ID,
    fields: {
      logdesc: 'Link monitor status warning', name, interface: srcintf, probeproto: protocol,
      msg: `Link Monitor changed state from ${before} to ${after}, protocol: ${protocol}.`,
    },
  };
}
