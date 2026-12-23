import type { NetworkPdu } from '@/network/core/NetworkPdu';
import { SNMP_ERROR_STATUS, SNMP_PDU_TYPE, type SnmpErrorStatus, type SnmpPacket, type SnmpPduType, type SnmpValue, type SnmpVarBinding } from '../types';
import {
  integer, requestPdu, tlv, TAG_COUNTER32, TAG_COUNTER64, TAG_END_OF_MIB_VIEW, TAG_GAUGE32, TAG_INTEGER, TAG_IP_ADDRESS, TAG_NO_SUCH_INSTANCE,
  TAG_NO_SUCH_OBJECT, TAG_NULL, TAG_OBJECT_ID, TAG_OCTET_STRING, TAG_SEQUENCE, TAG_TIMETICKS,
} from '../SnmpWire';

export const SNMP_V3_MAX_MESSAGE_SIZE = 65_507;
const SNMP_VERSION_3 = 3;
const USM_SECURITY_MODEL = 3;
const FLAG_AUTH = 0x01;
const FLAG_PRIV = 0x02;
const FLAG_REPORTABLE = 0x04;

export type UsmSecurityLevel = 'no-auth-no-priv' | 'auth-no-priv' | 'auth-priv';

export interface ScopedPdu {
  readonly contextEngineId: Uint8Array;
  readonly contextName: string;
  readonly pdu: SnmpPacket;
}

export interface UsmParameters {
  readonly engineId: Uint8Array;
  readonly engineBoots: number;
  readonly engineTime: number;
  readonly userName: string;
  readonly authParameters: Uint8Array;
  readonly privParameters: Uint8Array;
}

export interface SnmpV3Message extends NetworkPdu {
  type: 'snmp-v3';
  readonly messageId: number;
  readonly level: UsmSecurityLevel;
  readonly reportable: boolean;
  readonly security: UsmParameters;
  readonly data: { readonly kind: 'plain'; readonly scoped: ScopedPdu } | { readonly kind: 'encrypted'; readonly octets: Uint8Array };
}

const latin1 = (text: string): number[] => Array.from(text, (character) => character.charCodeAt(0) & 0xff);
const octetString = (octets: Iterable<number>): number[] => tlv(TAG_OCTET_STRING, [...octets]);

export function encodeScopedPdu(scoped: ScopedPdu): Uint8Array {
  return Uint8Array.from(tlv(TAG_SEQUENCE, [
    ...octetString(scoped.contextEngineId), ...octetString(latin1(scoped.contextName)), ...requestPdu(scoped.pdu),
  ]));
}

export function encodeSnmpV3Message(message: SnmpV3Message): Uint8Array {
  const { security } = message;
  const flags = (message.level === 'no-auth-no-priv' ? 0 : FLAG_AUTH) | (message.level === 'auth-priv' ? FLAG_PRIV : 0)
    | (message.reportable ? FLAG_REPORTABLE : 0);
  const header = tlv(TAG_SEQUENCE, [
    ...integer(message.messageId), ...integer(SNMP_V3_MAX_MESSAGE_SIZE), ...octetString([flags]), ...integer(USM_SECURITY_MODEL),
  ]);
  const usm = tlv(TAG_SEQUENCE, [
    ...octetString(security.engineId), ...integer(security.engineBoots), ...integer(security.engineTime), ...octetString(latin1(security.userName)),
    ...octetString(security.authParameters), ...octetString(security.privParameters),
  ]);
  const data = message.data.kind === 'plain' ? [...encodeScopedPdu(message.data.scoped)] : octetString(message.data.octets);
  return Uint8Array.from(tlv(TAG_SEQUENCE, [...integer(SNMP_VERSION_3), ...header, ...octetString(usm), ...data]));
}

interface Element {
  readonly tag: number;
  readonly content: Uint8Array;
}

class BerFault extends Error {}

class BerReader {
  private offset = 0;

  constructor(private readonly octets: Uint8Array) {}

  atEnd(): boolean { return this.offset >= this.octets.length; }

  next(expected?: number): Element {
    const tag = this.octet();
    if (expected !== undefined && tag !== expected) throw new BerFault('unexpected tag');
    const first = this.octet();
    let length = first;
    if (first >= 0x80) {
      length = 0;
      for (let count = first & 0x7f; count > 0; count--) length = length * 256 + this.octet();
    }
    if (this.offset + length > this.octets.length) throw new BerFault('truncated element');
    const content = this.octets.slice(this.offset, this.offset + length);
    this.offset += length;
    return { tag, content };
  }

  private octet(): number {
    if (this.offset >= this.octets.length) throw new BerFault('truncated element');
    return this.octets[this.offset++];
  }
}

function signedNumber(content: Uint8Array): bigint {
  if (content.length === 0) throw new BerFault('empty integer');
  let value = content[0] >= 0x80 ? -1n : 0n;
  for (const octet of content) value = (value << 8n) | BigInt(octet);
  return value;
}

function objectIdentifierText(content: Uint8Array): string {
  const subidentifiers: number[] = [];
  let value = 0;
  for (const octet of content) {
    value = value * 128 + (octet & 0x7f);
    if (octet < 0x80) { subidentifiers.push(value); value = 0; }
  }
  if (subidentifiers.length === 0) return '0.0';
  const [first, ...rest] = subidentifiers;
  const root = Math.min(Math.floor(first / 40), 2);
  return [root, first - root * 40, ...rest].join('.');
}

function octetsOrText(content: Uint8Array): string | Uint8Array {
  return content.every((octet) => octet >= 0x20 && octet < 0x7f) ? String.fromCharCode(...content) : content;
}

function decodeValue(element: Element): SnmpValue {
  const { tag, content } = element;
  switch (tag) {
    case TAG_INTEGER: return { type: 'integer', value: Number(signedNumber(content)) };
    case TAG_OCTET_STRING: return { type: 'octet-string', value: octetsOrText(content) };
    case TAG_NULL: return { type: 'null', value: null };
    case TAG_OBJECT_ID: return { type: 'object-id', value: objectIdentifierText(content) };
    case TAG_IP_ADDRESS: return { type: 'ipv4', value: [...content].join('.') };
    case TAG_COUNTER32: return { type: 'counter32', value: Number(signedNumber(content)) };
    case TAG_GAUGE32: return { type: 'gauge32', value: Number(signedNumber(content)) };
    case TAG_TIMETICKS: return { type: 'timeticks', value: Number(signedNumber(content)) };
    case TAG_COUNTER64: return { type: 'counter64', value: signedNumber(content).toString() };
    case TAG_NO_SUCH_OBJECT: return { type: 'no-such-object', value: null };
    case TAG_NO_SUCH_INSTANCE: return { type: 'no-such-instance', value: null };
    case TAG_END_OF_MIB_VIEW: return { type: 'end-of-mib-view', value: null };
    default: throw new BerFault('unknown value type');
  }
}

function decodeBindings(content: Uint8Array): SnmpVarBinding[] {
  const reader = new BerReader(content);
  const bindings: SnmpVarBinding[] = [];
  while (!reader.atEnd()) {
    const binding = new BerReader(reader.next(TAG_SEQUENCE).content);
    const oid = objectIdentifierText(binding.next(TAG_OBJECT_ID).content);
    bindings.push({ oid, value: decodeValue(binding.next()) });
  }
  return bindings;
}

function decodePdu(element: Element): SnmpPacket {
  const pduType = (Object.keys(SNMP_PDU_TYPE) as SnmpPduType[]).find((type) => SNMP_PDU_TYPE[type] === element.tag);
  if (pduType === undefined || pduType === 'trap-v1') throw new BerFault('unknown PDU');
  const reader = new BerReader(element.content);
  const [requestId, second, third] = [0, 1, 2].map(() => Number(signedNumber(reader.next(TAG_INTEGER).content)));
  const varBindings = decodeBindings(reader.next(TAG_SEQUENCE).content);
  const head = { type: 'snmp' as const, version: 'v2c' as const, community: '', pduType, requestId, varBindings };
  if (pduType === 'get-bulk-request') return { ...head, errorStatus: 'no-error', errorIndex: 0, nonRepeaters: second, maxRepetitions: third };
  const errorStatus = (Object.keys(SNMP_ERROR_STATUS) as SnmpErrorStatus[]).find((status) => SNMP_ERROR_STATUS[status] === second) ?? 'gen-err';
  return { ...head, errorStatus, errorIndex: third };
}

export function decodeScopedPdu(octets: Uint8Array): ScopedPdu | null {
  try {
    const scoped = new BerReader(new BerReader(octets).next(TAG_SEQUENCE).content);
    const contextEngineId = scoped.next(TAG_OCTET_STRING).content;
    const contextName = String.fromCharCode(...scoped.next(TAG_OCTET_STRING).content);
    return { contextEngineId, contextName, pdu: decodePdu(scoped.next()) };
  } catch (fault) {
    if (fault instanceof BerFault) return null;
    throw fault;
  }
}
