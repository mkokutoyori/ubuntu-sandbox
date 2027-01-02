import { bgpPeerNotification, OID_BGP_BACKWARD_TRANS_NOTIFICATION, type BgpPeerTransition } from '../../../../../snmp/Bgp4MibNotifications';
import { OID_SNMP_TRAPS, type SnmpNotification } from '../../../../../snmp/SnmpNotification';
import { OID_IF_INDEX_PREFIX, oidStartsWith, v, vb, type SnmpVarBinding } from '../../../../../snmp/types';
import { CISCO_MGMT, CPU_TOTAL } from './AsaSnmpOids';

const SYSLOG_HISTORY = `${CISCO_MGMT}.41.1.2.3.1`;
const SYSLOG_MESSAGE = `${CISCO_MGMT}.41.2.0.1`;
const IKE_PEER = `${CISCO_MGMT}.171.1.2.2.1`;
const IKE_TUNNEL = `${CISCO_MGMT}.171.1.2.3.1`;
const IPSEC_TUNNEL = `${CISCO_MGMT}.171.1.3.2.1`;
const VPN_NOTIFICATIONS = `${CISCO_MGMT}.171.2.0`;
const CONFIGURATION_HISTORY = `${CISCO_MGMT}.43.1.1`;
const CONFIGURATION_NOTIFICATIONS = `${CISCO_MGMT}.43.2.0`;
const FAILOVER_GROUP = `${CISCO_MGMT}.491.1.4.2.1.1`;
const FAILOVER_CHANGED = `${CISCO_MGMT}.491.0.3`;
const CPU_THRESHOLD = `${CISCO_MGMT}.109.1.2.4.1`;
const CPU_RISING = `${CISCO_MGMT}.109.2.0.1`;
const REMOTE_ACCESS = `${CISCO_MGMT}.392`;
const ENHANCED_MEMORY_POOL = `${CISCO_MGMT}.221.1.1.1.1`;
const NAT_PACKET_DISCARD = '1.3.6.1.2.1.123.0.1';
const EVENT_MIB = '1.3.6.1.2.1.88.2';
const INTERFACE_EXTENSION = '1.3.6.1.2.1.31.1.1.1';
const BGP_PEER_LAST_ERROR = '1.3.6.1.2.1.15.3.1.14';
const BGP_PEER_STATE = '1.3.6.1.2.1.15.3.1.2';
const COMMAND_LINE = 1;
const COMMAND_SOURCE = 2;
const RUNNING = 3;
const SINGLE_GROUP = 0;
const LARGEST_INTEGER = 0x7fffffff;
const HUNDREDTHS = 100;
const NO_LIMIT = 0;

const HA_ROLES = Object.freeze({ active: 9, standby: 10, unknown: 1 });
export type FailoverRole = keyof typeof HA_ROLES;

const TERMINALS = Object.freeze({ console: 3, virtual: 5 });
export type TerminalKind = keyof typeof TERMINALS;

export const COLD_START: SnmpNotification = { oid: `${OID_SNMP_TRAPS}.1`, objects: [] };
export const WARM_START: SnmpNotification = { oid: `${OID_SNMP_TRAPS}.2`, objects: [] };
export const AUTHENTICATION_FAILURE: SnmpNotification = { oid: `${OID_SNMP_TRAPS}.5`, objects: [] };

const octets = (address: string): Uint8Array => Uint8Array.from(address.split('.').map(Number));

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
    oid: `${VPN_NOTIFICATIONS}.${up ? 1 : 2}`,
    objects: [
      vb(`${IKE_PEER}.6.${index}`, v('octet-string', octets(local))), vb(`${IKE_PEER}.7.${index}`, v('octet-string', octets(remote))),
      vb(`${IKE_TUNNEL}.${up ? 15 : 16}.${index}`, v('integer', up ? seconds : seconds * HUNDREDTHS)),
    ],
  };
}

export interface IpsecTunnelStart { readonly index: number; readonly lifeSeconds: number; readonly lifeKilobytes: number }

export function ipsecTunnelStarted({ index, lifeSeconds, lifeKilobytes }: IpsecTunnelStart): SnmpNotification {
  return { oid: `${VPN_NOTIFICATIONS}.7`, objects: [vb(`${IPSEC_TUNNEL}.9.${index}`, v('integer', lifeSeconds)), vb(`${IPSEC_TUNNEL}.8.${index}`, v('integer', Math.min(LARGEST_INTEGER, lifeKilobytes)))] };
}

export function ipsecTunnelStopped(index: number, activeSeconds: number): SnmpNotification {
  return { oid: `${VPN_NOTIFICATIONS}.8`, objects: [vb(`${IPSEC_TUNNEL}.10.${index}`, v('integer', activeSeconds * HUNDREDTHS))] };
}

export function configurationManaged(event: number): SnmpNotification {
  const column = (number: number): string => `${CONFIGURATION_HISTORY}.6.1.${number}.${event}`;
  return { oid: `${CONFIGURATION_NOTIFICATIONS}.1`, objects: [vb(column(3), v('integer', COMMAND_LINE)), vb(column(4), v('integer', COMMAND_SOURCE)), vb(column(5), v('integer', RUNNING))] };
}

export function runningConfigurationChanged(event: number, changedTicks: number, terminal: TerminalKind): SnmpNotification {
  return {
    oid: `${CONFIGURATION_NOTIFICATIONS}.2`,
    objects: [vb(`${CONFIGURATION_HISTORY}.1.0`, v('timeticks', changedTicks)), vb(`${CONFIGURATION_HISTORY}.6.1.6.${event}`, v('integer', TERMINALS[terminal]))],
  };
}

export function failoverStateChanged(role: FailoverRole): SnmpNotification {
  return { oid: FAILOVER_CHANGED, objects: [vb(`${FAILOVER_GROUP}.1.${SINGLE_GROUP}`, v('integer', SINGLE_GROUP)), vb(`${FAILOVER_GROUP}.3.${SINGLE_GROUP}`, v('integer', HA_ROLES[role]))] };
}

export interface CpuThresholdFact { readonly threshold: number; readonly periodSeconds: number; readonly percent: number }

export function cpuRisingThreshold({ threshold, periodSeconds, percent }: CpuThresholdFact): SnmpNotification {
  return {
    oid: CPU_RISING,
    objects: [
      vb(`${CPU_THRESHOLD}.2.1.1`, v('gauge32', threshold)), vb(`${CPU_TOTAL}.10.1`, v('gauge32', percent)), vb(`${CPU_TOTAL}.11.1`, v('gauge32', 0)),
      vb(`${CPU_THRESHOLD}.3.1.1`, v('gauge32', periodSeconds)),
    ],
  };
}

function triggerFired(trigger: string, hot: SnmpVarBinding, objects: readonly SnmpVarBinding[]): SnmpNotification {
  const fact = (number: number): string => `${EVENT_MIB}.1.${number}.0`;
  return {
    oid: `${EVENT_MIB}.0.1`,
    objects: [
      vb(fact(1), v('octet-string', trigger)), vb(fact(2), v('octet-string', '')), vb(fact(3), v('octet-string', '')), vb(fact(4), v('object-id', hot.oid)),
      vb(fact(5), v('integer', Math.min(LARGEST_INTEGER, Number(hot.value.value)))), ...objects,
    ],
  };
}

export function memoryThresholdReached(usedBytes: number): SnmpNotification {
  const used = vb(`${ENHANCED_MEMORY_POOL}.18.1.1`, v('counter64', usedBytes));
  return triggerFired('memory-threshold', used, [vb(`${ENHANCED_MEMORY_POOL}.3.1.1`, v('octet-string', 'System memory')), used]);
}

export interface BusyLink { readonly index: number; readonly bytesIn: number; readonly bytesOut: number; readonly megabits: number }

export function linkThresholdReached({ index, bytesIn, bytesOut, megabits }: BusyLink): SnmpNotification {
  const received = vb(`${INTERFACE_EXTENSION}.6.${index}`, v('counter64', bytesIn));
  return triggerFired('link-threshold', received, [received, vb(`${INTERFACE_EXTENSION}.10.${index}`, v('counter64', bytesOut)), vb(`${INTERFACE_EXTENSION}.15.${index}`, v('gauge32', megabits))]);
}

export function natPacketDiscarded(interfaceIndex: number): SnmpNotification {
  return { oid: NAT_PACKET_DISCARD, objects: [vb(`${OID_IF_INDEX_PREFIX}.${interfaceIndex}`, v('integer', interfaceIndex))] };
}

export function tooManySessions(sessions: number, users: number, threshold: number): SnmpNotification {
  return {
    oid: `${REMOTE_ACCESS}.0.1`,
    objects: [
      vb(`${REMOTE_ACCESS}.1.3.1.0`, v('gauge32', sessions)), vb(`${REMOTE_ACCESS}.1.3.3.0`, v('gauge32', users)),
      vb(`${REMOTE_ACCESS}.1.1.1.0`, v('integer', NO_LIMIT)), vb(`${REMOTE_ACCESS}.1.1.2.0`, v('integer', NO_LIMIT)), vb(`${REMOTE_ACCESS}.1.6.1.0`, v('integer', threshold)),
    ],
  };
}

export function bgpPeerLost(transition: BgpPeerTransition): SnmpNotification | null {
  const notification = bgpPeerNotification(transition);
  if (notification?.oid !== OID_BGP_BACKWARD_TRANS_NOTIFICATION) return null;
  return { ...notification, objects: notification.objects.filter(({ oid }) => oidStartsWith(oid, BGP_PEER_LAST_ERROR) || oidStartsWith(oid, BGP_PEER_STATE)) };
}
