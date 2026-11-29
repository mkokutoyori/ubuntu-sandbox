import {
  SNMP_ERROR_STATUS, SNMP_PDU_TYPE, type SnmpMessage, type SnmpPacket, type SnmpTrapV1Packet, type SnmpValue, type SnmpVarBinding,
} from './types';

const TAG_INTEGER = 0x02;
const TAG_OCTET_STRING = 0x04;
const TAG_NULL = 0x05;
const TAG_OBJECT_ID = 0x06;
const TAG_SEQUENCE = 0x30;
const TAG_IP_ADDRESS = 0x40;
const TAG_COUNTER32 = 0x41;
const TAG_GAUGE32 = 0x42;
const TAG_TIMETICKS = 0x43;
const TAG_COUNTER64 = 0x46;
const TAG_NO_SUCH_OBJECT = 0x80;
const TAG_NO_SUCH_INSTANCE = 0x81;
const TAG_END_OF_MIB_VIEW = 0x82;
const VERSION_CODES = { v1: 0, v2c: 1 } as const;
const SHORT_FORM_LIMIT = 0x80;
const BITS_PER_OCTET = 8;

function lengthOctets(length: number): number[] {
  if (length < SHORT_FORM_LIMIT) return [length];
  const octets: number[] = [];
  for (let rest = length; rest > 0; rest = Math.floor(rest / 256)) octets.unshift(rest % 256);
  return [0x80 | octets.length, ...octets];
}

function tlv(tag: number, content: readonly number[]): number[] {
  return [tag, ...lengthOctets(content.length), ...content];
}

function signedOctets(value: bigint): number[] {
  const octets: number[] = [];
  let rest = value;
  do {
    octets.unshift(Number(rest & 0xffn));
    rest >>= BigInt(BITS_PER_OCTET);
  } while (rest !== 0n && rest !== -1n);
  const first = octets[0];
  if (value >= 0n && (first & 0x80) !== 0) octets.unshift(0);
  if (value < 0n && (first & 0x80) === 0) octets.unshift(0xff);
  return octets;
}

function unsignedOctets(value: bigint): number[] {
  const octets: number[] = [];
  let rest = value;
  do {
    octets.unshift(Number(rest & 0xffn));
    rest >>= BigInt(BITS_PER_OCTET);
  } while (rest !== 0n);
  if ((octets[0] & 0x80) !== 0) octets.unshift(0);
  return octets;
}

function integer(value: number | bigint): number[] {
  return tlv(TAG_INTEGER, signedOctets(BigInt(value)));
}

function objectIdentifier(oid: string): number[] {
  const arcs = oid.replace(/^\./, '').split('.').map((arc) => Number(arc));
  const content: number[] = [];
  const subidentifiers = arcs.length >= 2 ? [arcs[0] * 40 + arcs[1], ...arcs.slice(2)] : arcs;
  for (const subidentifier of subidentifiers) {
    const groups: number[] = [];
    let rest = subidentifier;
    do {
      groups.unshift(rest % 128);
      rest = Math.floor(rest / 128);
    } while (rest > 0);
    for (let i = 0; i < groups.length; i++) content.push(i < groups.length - 1 ? groups[i] | 0x80 : groups[i]);
  }
  return tlv(TAG_OBJECT_ID, content);
}

function textOctets(value: string | number | Uint8Array | null): number[] {
  if (value instanceof Uint8Array) return Array.from(value);
  return Array.from(String(value ?? ''), (character) => character.charCodeAt(0) & 0xff);
}

function value(snmpValue: SnmpValue): number[] {
  const raw = snmpValue.value;
  switch (snmpValue.type) {
    case 'integer': return integer(Number(raw));
    case 'octet-string': return tlv(TAG_OCTET_STRING, textOctets(raw));
    case 'object-id': return objectIdentifier(String(raw));
    case 'null': return tlv(TAG_NULL, []);
    case 'ipv4': return tlv(TAG_IP_ADDRESS, String(raw).split('.').map((octet) => Number(octet) & 0xff));
    case 'counter32': return tlv(TAG_COUNTER32, unsignedOctets(BigInt(Number(raw))));
    case 'gauge32': return tlv(TAG_GAUGE32, unsignedOctets(BigInt(Number(raw))));
    case 'timeticks': return tlv(TAG_TIMETICKS, unsignedOctets(BigInt(Number(raw))));
    case 'counter64': return tlv(TAG_COUNTER64, unsignedOctets(BigInt(typeof raw === 'string' ? raw : Number(raw))));
    case 'no-such-object': return tlv(TAG_NO_SUCH_OBJECT, []);
    case 'no-such-instance': return tlv(TAG_NO_SUCH_INSTANCE, []);
    default: return tlv(TAG_END_OF_MIB_VIEW, []);
  }
}

function variableBindings(bindings: readonly SnmpVarBinding[]): number[] {
  return tlv(TAG_SEQUENCE, bindings.flatMap((binding) => tlv(TAG_SEQUENCE, [...objectIdentifier(binding.oid), ...value(binding.value)])));
}

function requestPdu(message: SnmpPacket): number[] {
  return tlv(SNMP_PDU_TYPE[message.pduType], [
    ...integer(message.requestId),
    ...integer(message.pduType === 'get-bulk-request' ? message.nonRepeaters ?? 0 : SNMP_ERROR_STATUS[message.errorStatus]),
    ...integer(message.pduType === 'get-bulk-request' ? message.maxRepetitions ?? 0 : message.errorIndex),
    ...variableBindings(message.varBindings),
  ]);
}

function trapPdu(message: SnmpTrapV1Packet): number[] {
  return tlv(SNMP_PDU_TYPE['trap-v1'], [
    ...objectIdentifier(message.enterprise), ...tlv(TAG_IP_ADDRESS, message.agentAddress.toString().split('.').map((octet) => Number(octet))),
    ...integer(message.genericTrap), ...integer(message.specificTrap), ...tlv(TAG_TIMETICKS, unsignedOctets(BigInt(message.timestamp))),
    ...variableBindings(message.varBindings),
  ]);
}

export function encodeSnmpMessage(message: SnmpMessage): Uint8Array {
  const pdu = message.pduType === 'trap-v1' ? trapPdu(message) : requestPdu(message);
  return Uint8Array.from(tlv(TAG_SEQUENCE, [...integer(VERSION_CODES[message.version]), ...tlv(TAG_OCTET_STRING, textOctets(message.community)), ...pdu]));
}

export function snmpDatagramBytes(message: SnmpMessage): number {
  return encodeSnmpMessage(message).length;
}
