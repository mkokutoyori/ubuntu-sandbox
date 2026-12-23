import { md5 } from '@/crypto/hash/md5';
import { concatBytes, utf8ToBytes } from '@/crypto/encoding';

const NET_SNMP_ENTERPRISE = Uint8Array.of(0x80, 0x00, 0x1f, 0x88);
const FORMAT_TEXT = 0x04;
const FORMAT_NET_SNMP_RANDOM = 0x80;
const RANDOM_PART_LENGTH = 12;
const HIGH_TIME_OCTETS = 4;

export function textEngineId(enterprise: Uint8Array, text: string): Uint8Array {
  return concatBytes([enterprise, Uint8Array.of(FORMAT_TEXT), utf8ToBytes(text)]);
}

export function netSnmpEngineId(configured: string | null, machineSeed: string): Uint8Array {
  if (configured !== null && configured !== '') return textEngineId(NET_SNMP_ENTERPRISE, configured);
  const generated = md5(utf8ToBytes(machineSeed)).slice(0, RANDOM_PART_LENGTH);
  generated.fill(0, RANDOM_PART_LENGTH - HIGH_TIME_OCTETS);
  return concatBytes([NET_SNMP_ENTERPRISE, Uint8Array.of(FORMAT_NET_SNMP_RANDOM), generated]);
}
