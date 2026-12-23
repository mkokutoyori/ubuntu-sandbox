import { encodeSnmpMessage } from './SnmpWire';
import type { SnmpMessage } from './types';
import { encodeSnmpV3Message, type SnmpV3Message } from './v3/SnmpV3Message';

export type SnmpDatagram = SnmpMessage | SnmpV3Message;

export function isSnmpDatagram(payload: unknown): payload is SnmpDatagram {
  const type = (payload as { readonly type?: string } | null | undefined)?.type;
  return type === 'snmp' || type === 'snmp-v3';
}

export function encodeSnmpDatagram(datagram: SnmpDatagram): Uint8Array {
  return datagram.type === 'snmp-v3' ? encodeSnmpV3Message(datagram) : encodeSnmpMessage(datagram);
}

export function snmpDatagramBytes(datagram: SnmpDatagram): number {
  return encodeSnmpDatagram(datagram).length;
}
