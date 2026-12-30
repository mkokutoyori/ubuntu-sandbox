import type { FirewallSnmpIdentity, FirewallTrap, FirewallTrapContext, FirewallTrapFact } from '../../../mgmt/FirewallSnmp';
import { OID_LINK_DOWN, OID_LINK_UP, OID_SNMP_TRAPS, type SnmpNotification } from '../../../../../snmp/SnmpNotification';
import { OID_IF_ADMIN_STATUS_PREFIX, OID_IF_INDEX_PREFIX, OID_IF_OPER_STATUS_PREFIX, v, vb, type SnmpValue } from '../../../../../snmp/types';

const CISCO_PRODUCTS = '1.3.6.1.4.1.9.1';
const CISCO_MGMT = '1.3.6.1.4.1.9.9';
const VIRTUAL_ASA = `${CISCO_PRODUCTS}.1902`;
const CPU_TOTAL = `${CISCO_MGMT}.109.1.1.1.1`;
const MEMORY_POOL = `${CISCO_MGMT}.48.1.1.1`;
const CONNECTION_STATISTICS = `${CISCO_MGMT}.147.1.2.2.2.1`;
const PROTOCOL_IP = 40;
const IN_USE = 6;
const HIGHEST = 7;
const SYSLOG_HISTORY = `${CISCO_MGMT}.41.1.2.3.1`;
const SYSLOG_MESSAGE = `${CISCO_MGMT}.41.2.0.1`;
const IKE_PEER = `${CISCO_MGMT}.171.1.2.2.1`;
const IKE_TUNNEL = `${CISCO_MGMT}.171.1.2.3.1`;
const IPSEC_NOTIFICATIONS = `${CISCO_MGMT}.171.2.0`;

export const COLD_START: SnmpNotification = { oid: `${OID_SNMP_TRAPS}.1`, objects: [] };
export const AUTHENTICATION_FAILURE: SnmpNotification = { oid: `${OID_SNMP_TRAPS}.5`, objects: [] };

export interface AsaSnmpFacts {
  engineId(): Uint8Array;
  cpuPercent(): number;
  memory(): { readonly usedKib: number; readonly totalKib: number };
  connections(): { readonly now: number; readonly most: number };
  sendsLinkTrap(up: boolean): boolean;
}

function linkTrap(fact: Extract<FirewallTrapFact, { kind: 'link' }>, context: FirewallTrapContext): readonly FirewallTrap[] {
  const index = context.interfaceIndex(fact.port);
  if (index === null) return [];
  const objects = [OID_IF_INDEX_PREFIX, OID_IF_ADMIN_STATUS_PREFIX, OID_IF_OPER_STATUS_PREFIX].flatMap((prefix) => {
    const value = context.value(`${prefix}.${index}`);
    return value === null ? [] : [vb(`${prefix}.${index}`, value)];
  });
  return [{ event: null, notification: { oid: fact.up ? OID_LINK_UP : OID_LINK_DOWN, objects } }];
}

export function asaSnmpIdentity(facts: AsaSnmpFacts): FirewallSnmpIdentity {
  const gauge = (read: () => number) => (): SnmpValue => v('gauge32', Math.max(0, Math.round(read())));
  const text = (words: string) => (): SnmpValue => v('octet-string', words);
  const connection = `${PROTOCOL_IP}`;
  return {
    engineId: () => facts.engineId(),
    sysObjectId: VIRTUAL_ASA,
    objects: new Map<string, () => SnmpValue>([
      [`${MEMORY_POOL}.2.1`, text('System memory')],
      [`${MEMORY_POOL}.5.1`, gauge(() => facts.memory().usedKib * 1024)],
      [`${MEMORY_POOL}.6.1`, gauge(() => (facts.memory().totalKib - facts.memory().usedKib) * 1024)],
      [`${CPU_TOTAL}.6.1`, gauge(() => facts.cpuPercent())],
      [`${CPU_TOTAL}.7.1`, gauge(() => facts.cpuPercent())],
      [`${CPU_TOTAL}.8.1`, gauge(() => facts.cpuPercent())],
      [`${CONNECTION_STATISTICS}.3.${connection}.${IN_USE}`, text('number of connections currently in use by the entire firewall')],
      [`${CONNECTION_STATISTICS}.3.${connection}.${HIGHEST}`, text('highest number of connections in use at any one time since system startup')],
      [`${CONNECTION_STATISTICS}.5.${connection}.${IN_USE}`, gauge(() => facts.connections().now)],
      [`${CONNECTION_STATISTICS}.5.${connection}.${HIGHEST}`, gauge(() => facts.connections().most)],
    ]),
    tables: () => new Map(),
    traps: (fact, context) => (fact.kind === 'link' && facts.sendsLinkTrap(fact.up) ? linkTrap(fact, context) : []),
  };
}

export interface LoggedMessage {
  readonly index: number;
  readonly level: number;
  readonly id: string;
  readonly text: string;
  readonly uptimeTicks: number;
}

export function syslogNotification({ index, level, id, text, uptimeTicks }: LoggedMessage): SnmpNotification {
  return {
    oid: SYSLOG_MESSAGE,
    objects: [
      vb(`${SYSLOG_HISTORY}.2.${index}`, v('octet-string', 'ASA')), vb(`${SYSLOG_HISTORY}.3.${index}`, v('integer', level + 1)),
      vb(`${SYSLOG_HISTORY}.4.${index}`, v('octet-string', id)), vb(`${SYSLOG_HISTORY}.5.${index}`, v('octet-string', text)),
      vb(`${SYSLOG_HISTORY}.6.${index}`, v('timeticks', uptimeTicks)),
    ],
  };
}

export interface IkeTunnelFact {
  readonly up: boolean;
  readonly index: number;
  readonly local: string;
  readonly remote: string;
  readonly seconds: number;
}

export function ikeTunnelNotification({ up, index, local, remote, seconds }: IkeTunnelFact): SnmpNotification {
  return {
    oid: `${IPSEC_NOTIFICATIONS}.${up ? 1 : 2}`,
    objects: [
      vb(`${IKE_PEER}.6.${index}`, v('octet-string', octets(local))), vb(`${IKE_PEER}.7.${index}`, v('octet-string', octets(remote))),
      up ? vb(`${IKE_TUNNEL}.15.${index}`, v('integer', seconds)) : vb(`${IKE_TUNNEL}.16.${index}`, v('timeticks', seconds * 100)),
    ],
  };
}

const octets = (address: string): Uint8Array => Uint8Array.from(address.split('.').map(Number));
