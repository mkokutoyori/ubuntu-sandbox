import type { Severity } from '../../inspection/config/LoggingConfig';

export type FirewallLogEvent =
  | 'session-built'
  | 'session-torn-down'
  | 'policy-deny'
  | 'inbound-connection-denied'
  | 'policy-log'
  | 'translation-created';

export interface FirewallLogMessage {
  readonly id: string;
  readonly severity: Severity;
}

export type FirewallSyslogCatalog =
  Readonly<Partial<Record<FirewallLogEvent, FirewallLogMessage>>>;

export interface FirewallLogFacts {
  readonly protocol: string;
  readonly ingressZone: string;
  readonly egressZone: string;
  readonly sourceIP: string;
  readonly sourcePort: number;
  readonly destinationIP: string;
  readonly destinationPort: number;
  readonly sessionId?: number;
  readonly ruleId?: string;
  readonly ruleName?: string;
  readonly permitted?: boolean;
  readonly severity?: Severity;
  readonly hits?: number;
  readonly intervalSec?: number;
  readonly tcpFlags?: string;
  readonly icmpType?: number;
  readonly icmpCode?: number;
  readonly reason?: string;
}

export function firewallLogText(event: FirewallLogEvent, facts: FirewallLogFacts): string {
  const source = `${facts.ingressZone}:${facts.sourceIP}/${facts.sourcePort}`;
  const destination = `${facts.egressZone}:${facts.destinationIP}/${facts.destinationPort}`;

  switch (event) {
    case 'session-built':
      return `Built inbound ${facts.protocol} connection ${facts.sessionId ?? 0}`
        + ` for ${source} to ${destination}`;
    case 'session-torn-down':
      return `Teardown ${facts.protocol} connection ${facts.sessionId ?? 0}`
        + ` for ${source} to ${destination} duration 0:00:00`
        + ` bytes 0 ${facts.reason ?? 'Connection timeout'}`;
    case 'policy-deny':
      return `Deny ${facts.protocol.toLowerCase()} src ${endpoint(facts, 'source')} dst ${endpoint(facts, 'destination')}`
        + `${icmpDetail(facts)} by access-group "${facts.ruleName ?? facts.ruleId ?? 'implicit'}" [0x0, 0x0]`;
    case 'inbound-connection-denied':
      return `Inbound ${facts.protocol} connection denied from ${facts.sourceIP}/${facts.sourcePort} to ${facts.destinationIP}/${facts.destinationPort}`
        + ` flags ${facts.tcpFlags ?? ''} on interface ${facts.ingressZone}`;
    case 'policy-log':
      return `access-list ${facts.ruleName ?? facts.ruleId} ${facts.permitted ? 'permitted' : 'denied'} ${facts.protocol.toLowerCase()}`
        + ` ${facts.ingressZone}/${facts.sourceIP}(${facts.sourcePort}) -> ${facts.egressZone}/${facts.destinationIP}(${facts.destinationPort})`
        + ` hit-cnt ${facts.hits ?? 1} ${(facts.hits ?? 1) === 1 ? 'first hit' : `${facts.intervalSec}-second interval`} [0x0, 0x0]`;
    case 'translation-created':
      return `Built dynamic ${facts.protocol} translation from ${source} to ${destination}`;
  }
}

function endpoint(facts: FirewallLogFacts, side: 'source' | 'destination'): string {
  const zone = side === 'source' ? facts.ingressZone : facts.egressZone;
  const address = side === 'source' ? facts.sourceIP : facts.destinationIP;
  const port = side === 'source' ? facts.sourcePort : facts.destinationPort;
  return facts.icmpType === undefined ? `${zone}:${address}/${port}` : `${zone}:${address}`;
}

function icmpDetail(facts: FirewallLogFacts): string {
  return facts.icmpType === undefined ? '' : ` (type ${facts.icmpType}, code ${facts.icmpCode ?? 0})`;
}
