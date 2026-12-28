import { hmac } from '@/crypto/mac';
import { MD5, SHA1, SHA256, SHA384, SHA512, sha256, type HashAlgorithm } from '@/crypto/hash';
import { BLOCK_CIPHERS, LEGACY_CIPHERS, type NamedCipher } from '@/crypto/cipher/namedCiphers';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@/crypto/encoding';
import { u32 } from '../core/WireBytes';
import { IP_PROTO_ESP, IP_PROTO_OSPF, type IPv6Packet } from '../core/types';
import { ospfv3PacketBytes } from './Ospf3Wire';
import { ospfv3PacketOf } from './Ospf3Reader';
import type { OSPFPacket } from './types';

export type Ospfv3Digest = 'md5' | 'sha1' | 'sha256' | 'sha384' | 'sha512';
export type Ospfv3Cipher = 'null' | 'des' | '3des' | 'aes128' | 'aes192' | 'aes256';

export interface Ospfv3Authentication {
  readonly spi: number;
  readonly algorithm: Ospfv3Digest;
  readonly key: string;
  readonly encryption?: { readonly algorithm: Ospfv3Cipher; readonly key: string };
}

export interface AuthenticationHeader {
  readonly spi: number;
  readonly integrityCheck: string;
}

export interface Ospfv3EspPayload {
  readonly type: 'ospfv3-esp';
  readonly spi: number;
  readonly sequenceNumber: number;
  readonly protectedBytes: string;
  readonly integrityCheck: string;
}

const HASHES: Readonly<Record<Ospfv3Digest, HashAlgorithm>> = {
  md5: MD5, sha1: SHA1, sha256: SHA256, sha384: SHA384, sha512: SHA512,
};
const INTEGRITY_CHECK_BYTES: Readonly<Record<Ospfv3Digest, number>> = { md5: 12, sha1: 12, sha256: 16, sha384: 24, sha512: 32 };
const CIPHERS: Readonly<Record<Exclude<Ospfv3Cipher, 'null'>, NamedCipher>> = {
  des: LEGACY_CIPHERS['des-cbc'],
  '3des': BLOCK_CIPHERS['des-ede3-cbc'],
  aes128: BLOCK_CIPHERS['aes-128-cbc'],
  aes192: BLOCK_CIPHERS['aes-192-cbc'],
  aes256: BLOCK_CIPHERS['aes-256-cbc'],
};
const ESP_HEADER_BYTES = 8;
const ESP_WORD_BYTES = 4;
const ESP_TRAILER_BYTES = 2;

function integrityCheck({ algorithm, key }: Ospfv3Authentication, message: readonly number[]): string {
  return bytesToHex(hmac(HASHES[algorithm], hexToBytes(key), Uint8Array.from(message)).subarray(0, INTEGRITY_CHECK_BYTES[algorithm]));
}

function withTrailer(plain: readonly number[], blockSize: number): Uint8Array {
  const padding = (blockSize - ((plain.length + ESP_TRAILER_BYTES) % blockSize)) % blockSize;
  return Uint8Array.from([...plain, ...Array.from({ length: padding }, (_, index) => index + 1), padding, IP_PROTO_OSPF]);
}

function withoutTrailer(padded: Uint8Array): Uint8Array | null {
  const padding = padded[padded.length - ESP_TRAILER_BYTES];
  const end = padded.length - ESP_TRAILER_BYTES - padding;
  return padded[padded.length - 1] === IP_PROTO_OSPF && end >= 0 ? padded.subarray(0, end) : null;
}

function cipherOf(association: Ospfv3Authentication): { cipher: NamedCipher; key: Uint8Array } | null {
  const encryption = association.encryption;
  if (!encryption || encryption.algorithm === 'null') return null;
  return { cipher: CIPHERS[encryption.algorithm], key: hexToBytes(encryption.key) };
}

function espPayload(association: Ospfv3Authentication, sequenceNumber: number, plain: readonly number[]): Ospfv3EspPayload {
  const encryption = cipherOf(association);
  let body: Uint8Array;
  if (encryption) {
    const { cipher, key } = encryption;
    const iv = sha256(utf8ToBytes(`${association.spi}:${sequenceNumber}:${association.encryption?.key}`)).subarray(0, cipher.ivLen);
    body = Uint8Array.from([...iv, ...cipher.seal(key, iv, withTrailer(plain, cipher.ivLen), false)]);
  } else {
    body = withTrailer(plain, ESP_WORD_BYTES);
  }
  return {
    type: 'ospfv3-esp', spi: association.spi, sequenceNumber, protectedBytes: bytesToHex(body),
    integrityCheck: integrityCheck(association, [...u32(association.spi), ...u32(sequenceNumber), ...body]),
  };
}

export function ospfv3EspBytes(esp: Ospfv3EspPayload): number[] {
  return [...u32(esp.spi), ...u32(esp.sequenceNumber), ...hexToBytes(esp.protectedBytes), ...hexToBytes(esp.integrityCheck)];
}

function openEsp(association: Ospfv3Authentication, esp: Ospfv3EspPayload): OSPFPacket | null {
  const body = hexToBytes(esp.protectedBytes);
  if (esp.spi !== association.spi) return null;
  if (integrityCheck(association, [...u32(esp.spi), ...u32(esp.sequenceNumber), ...body]) !== esp.integrityCheck) return null;
  const encryption = cipherOf(association);
  if (!encryption) {
    const plain = withoutTrailer(body);
    return plain && ospfv3PacketOf(plain);
  }
  const { cipher, key } = encryption;
  if (body.length <= cipher.ivLen || (body.length - cipher.ivLen) % cipher.ivLen !== 0) return null;
  const plain = withoutTrailer(cipher.open(key, body.subarray(0, cipher.ivLen), body.subarray(cipher.ivLen), false));
  return plain && ospfv3PacketOf(plain);
}

export function protectOspfv3(association: Ospfv3Authentication, packet: IPv6Packet, sequenceNumber: number): IPv6Packet {
  const bytes = ospfv3PacketBytes(packet.payload as OSPFPacket, packet.sourceIP.toString(), packet.destinationIP.toString());
  if (!association.encryption) {
    return { ...packet, authenticationHeader: { spi: association.spi, integrityCheck: integrityCheck(association, bytes) } };
  }
  const payload = espPayload(association, sequenceNumber, bytes);
  const payloadLength = ESP_HEADER_BYTES + (payload.protectedBytes.length + payload.integrityCheck.length) / 2;
  return { ...packet, nextHeader: IP_PROTO_ESP, payload, payloadLength };
}

export function isOspfv3Traffic(packet: IPv6Packet): boolean {
  const payload = packet.payload as { type?: string; version?: number } | undefined;
  if (packet.nextHeader === IP_PROTO_ESP) return payload?.type === 'ospfv3-esp';
  return packet.nextHeader === IP_PROTO_OSPF && payload?.type === 'ospf' && payload.version === 3;
}

export function openOspfv3(association: Ospfv3Authentication | undefined, packet: IPv6Packet): OSPFPacket | null {
  const payload = packet.payload as OSPFPacket | Ospfv3EspPayload;
  if (payload.type === 'ospfv3-esp') return association?.encryption ? openEsp(association, payload) : null;
  const header: AuthenticationHeader | undefined = packet.authenticationHeader;
  if (!association) return header ? null : payload;
  if (association.encryption || !header || header.spi !== association.spi) return null;
  const bytes = ospfv3PacketBytes(payload, packet.sourceIP.toString(), packet.destinationIP.toString());
  return integrityCheck(association, bytes) === header.integrityCheck ? payload : null;
}
