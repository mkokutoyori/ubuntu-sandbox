import type { FirewallSnmpIdentity, FirewallTrap, FirewallTrapContext, FirewallTrapFact } from '../../../mgmt/FirewallSnmp';
import { ospfNbrStateChange } from '../../../../../snmp/OspfTrapMibNotifications';
import { OID_LINK_DOWN, OID_LINK_UP } from '../../../../../snmp/SnmpNotification';
import { OID_IF_ADMIN_STATUS_PREFIX, OID_IF_INDEX_PREFIX, OID_IF_OPER_STATUS_PREFIX, v, vb, type SnmpValue } from '../../../../../snmp/types';
import { bgpPeerLost } from './AsaSnmpNotifications';
import { CISCO_MGMT, CPU_TOTAL } from './AsaSnmpOids';

const CISCO_PRODUCTS = '1.3.6.1.4.1.9.1';
const VIRTUAL_ASA = `${CISCO_PRODUCTS}.1902`;
const MEMORY_POOL = `${CISCO_MGMT}.48.1.1.1`;
const CONNECTION_STATISTICS = `${CISCO_MGMT}.147.1.2.2.2.1`;
const PROTOCOL_IP = 40;
const IN_USE = 6;
const HIGHEST = 7;

export interface AsaSnmpFacts {
  engineId(): Uint8Array;
  cpuPercent(): number;
  memory(): { readonly usedKib: number; readonly totalKib: number };
  connections(): { readonly now: number; readonly most: number };
  sends(trap: 'linkup' | 'linkdown' | 'peer-flap'): boolean;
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
    traps: (fact, context) => {
      if (fact.kind === 'link') return facts.sends(fact.up ? 'linkup' : 'linkdown') ? linkTrap(fact, context) : [];
      if (fact.kind !== 'bgp-peer' && fact.kind !== 'ospf-neighbor') return [];
      const notification = fact.kind === 'bgp-peer' ? bgpPeerLost(fact.transition) : ospfNbrStateChange(fact.transition);
      return notification === null || !facts.sends('peer-flap') ? [] : [{ event: null, notification }];
    },
  };
}
