import { hmac } from '@/crypto/mac';
import { MD5, SHA1 } from '@/crypto/hash';
import { bytesToHex, hexToBytes } from '@/crypto/encoding';
import { ospfv3PacketBytes } from './Ospf3Wire';
import type { OSPFPacketHeader } from './types';

export interface Ospfv3Authentication {
  readonly spi: number;
  readonly algorithm: 'md5' | 'sha1';
  readonly key: string;
}

export interface AuthenticationHeader {
  readonly spi: number;
  readonly integrityCheck: string;
}

const HASHES = { md5: MD5, sha1: SHA1 } as const;

export function authenticationHeaderFor(
  association: Ospfv3Authentication, packet: OSPFPacketHeader, source: string, destination: string,
): AuthenticationHeader {
  const message = Uint8Array.from(ospfv3PacketBytes(packet, source, destination));
  return {
    spi: association.spi,
    integrityCheck: bytesToHex(hmac(HASHES[association.algorithm], hexToBytes(association.key), message)),
  };
}

export function isAuthentic(
  association: Ospfv3Authentication, header: AuthenticationHeader, packet: OSPFPacketHeader, source: string, destination: string,
): boolean {
  if (header.spi !== association.spi) return false;
  return authenticationHeaderFor(association, packet, source, destination).integrityCheck === header.integrityCheck;
}
