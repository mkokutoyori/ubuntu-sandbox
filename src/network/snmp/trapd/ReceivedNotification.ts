import type { UsmSecurityLevel } from '../v3/SnmpV3Message';
import { IPAddress } from '../../core/types';
import type { DialAddress } from '../../tcp/dial';
import { OID_SYS_UPTIME, v, vb, type SnmpMessage, type SnmpVarBinding } from '../types';
import { OID_SNMP_TRAP_OID, OID_SNMP_TRAPS } from '../SnmpNotification';

export const OID_SNMP_TRAP_ADDRESS = '1.3.6.1.6.3.18.1.3.0';
export const OID_SNMP_TRAP_COMMUNITY = '1.3.6.1.6.3.18.1.4.0';
export const OID_SNMP_TRAP_ENTERPRISE = '1.3.6.1.6.3.1.1.4.3.0';

export const TRAP_ENTERPRISE_SPECIFIC = 6;

export type NotificationCommand = 'trap' | 'trap2' | 'inform';

export interface NotificationPrincipal {
  readonly user: string;
  readonly level: UsmSecurityLevel;
  readonly contextName: string;
}

export interface ReceivedNotification {
  readonly command: NotificationCommand;
  readonly version: 'v1' | 'v2c' | 'v3';
  readonly principal?: NotificationPrincipal;
  readonly community: string;
  readonly variables: readonly SnmpVarBinding[];
  readonly trapType: number;
  readonly specificType: number;
  readonly enterprise: string;
  readonly agentAddress: IPAddress;
  readonly time: number;
  readonly requestId: number;
  readonly original: SnmpMessage;
  readonly source: DialAddress;
  readonly sourcePort: number;
  readonly local: DialAddress;
  readonly localPort: number;
}

export interface NotificationEndpoints {
  readonly source: DialAddress;
  readonly sourcePort: number;
  readonly local: DialAddress;
  readonly localPort: number;
}

const UNSPECIFIED = new IPAddress('0.0.0.0');

export function receivedNotification(
  message: SnmpMessage, endpoints: NotificationEndpoints, principal?: NotificationPrincipal,
): ReceivedNotification | null {
  if (message.pduType === 'trap-v1') {
    return {
      command: 'trap', version: 'v1', community: message.community, variables: message.varBindings,
      trapType: message.genericTrap, specificType: message.specificTrap, enterprise: message.enterprise,
      agentAddress: message.agentAddress, time: message.timestamp, requestId: 0, original: message, ...endpoints,
    };
  }
  if (message.pduType !== 'trap-v2' && message.pduType !== 'inform-request') return null;
  return {
    command: message.pduType === 'trap-v2' ? 'trap2' : 'inform', version: principal === undefined ? message.version : 'v3',
    ...(principal === undefined ? {} : { principal }),
    community: message.community, variables: message.varBindings,
    trapType: 0, specificType: 0, enterprise: '', agentAddress: UNSPECIFIED, time: 0,
    requestId: message.requestId, original: message, ...endpoints,
  };
}

export function builtTrapOid(notification: ReceivedNotification): string {
  if (notification.trapType === TRAP_ENTERPRISE_SPECIFIC) {
    return `${notification.enterprise}.0.${notification.specificType}`;
  }
  return `${OID_SNMP_TRAPS}.${notification.trapType + 1}`;
}

export function dispatchTrapOid(notification: ReceivedNotification): string | null {
  if (notification.command === 'trap') {
    if (notification.trapType === TRAP_ENTERPRISE_SPECIFIC) {
      const arcs = notification.enterprise.split('.');
      const base = arcs[arcs.length - 1] === '0' ? notification.enterprise : `${notification.enterprise}.0`;
      return `${base}.${notification.specificType}`;
    }
    return `${OID_SNMP_TRAPS}.${notification.trapType + 1}`;
  }
  const [, second] = notification.variables;
  if (second !== undefined && second.oid === OID_SNMP_TRAP_OID) return String(second.value.value);
  const found = notification.variables.find((binding) => binding.oid === OID_SNMP_TRAP_OID);
  return found === undefined ? null : String(found.value.value);
}

export function asVersion2(notification: ReceivedNotification): ReceivedNotification {
  if (notification.command !== 'trap') return notification;
  const variables: SnmpVarBinding[] = [
    vb(OID_SYS_UPTIME, v('timeticks', notification.time)),
    vb(OID_SNMP_TRAP_OID, v('object-id', builtTrapOid(notification))),
    ...notification.variables,
  ];
  const present = (oid: string): boolean => variables.some((binding) => binding.oid === oid);
  if (!present(OID_SNMP_TRAP_ADDRESS) && !notification.agentAddress.equals(UNSPECIFIED)) {
    variables.push(vb(OID_SNMP_TRAP_ADDRESS, v('ipv4', notification.agentAddress.toString())));
  }
  if (!present(OID_SNMP_TRAP_COMMUNITY)) {
    variables.push(vb(OID_SNMP_TRAP_COMMUNITY, v('octet-string', notification.community)));
  }
  if (!present(OID_SNMP_TRAP_ENTERPRISE)) {
    variables.push(vb(OID_SNMP_TRAP_ENTERPRISE, v('object-id', notification.enterprise)));
  }
  return { ...notification, command: 'trap2', variables };
}
