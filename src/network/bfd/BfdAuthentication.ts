import { bytesToHex, equalBytes, hexToBytes, utf8ToBytes } from '@/crypto/encoding';
import { md5 } from '@/crypto/hash/md5';
import { sha1 } from '@/crypto/hash/sha1';
import { BFD_DIGEST_BYTES, bfdControlBytes } from './BfdWire';
import { BFD_SEQUENCE_SPACE, type BfdAuthenticationKey, type BfdAuthenticationSection, type BfdPacket } from './types';

const SEQUENCE_WINDOW_PER_MULTIPLIER = 3;

export type BfdAuthenticationVerdict = 'accepted' | 'auth-version' | 'auth-length' | 'auth-sequence' | 'auth-failed';

const isMeticulous = (type: BfdAuthenticationKey['type']): boolean => type.startsWith('meticulous');

export function sequenceAfter(sequence: number, key: BfdAuthenticationKey, contentsChanged: boolean): number {
  return isMeticulous(key.type) || contentsChanged ? (sequence + 1) % BFD_SEQUENCE_SPACE : sequence;
}

function digestOf(packet: BfdPacket, section: BfdAuthenticationSection, secret: string): Uint8Array {
  const length = BFD_DIGEST_BYTES[section.type];
  const padded = new Uint8Array(length);
  padded.set(utf8ToBytes(secret).slice(0, length));
  const covered = Uint8Array.from(bfdControlBytes({ ...packet, authPresent: true, authentication: { ...section, digest: bytesToHex(padded) } }));
  return section.type.endsWith('md5') ? md5(covered) : sha1(covered);
}

export function signBfdPacket(packet: BfdPacket, key: BfdAuthenticationKey, sequence: number): BfdPacket {
  const section: BfdAuthenticationSection = { type: key.type, keyId: key.keyId, sequence, digest: '' };
  return { ...packet, authPresent: true, authentication: { ...section, digest: bytesToHex(digestOf(packet, section, key.secret)) } };
}

function sequenceAcceptable(section: BfdAuthenticationSection, lastSequence: number | null, detectMultiplier: number): boolean {
  if (lastSequence === null) return true;
  const ahead = (section.sequence - lastSequence + BFD_SEQUENCE_SPACE) % BFD_SEQUENCE_SPACE;
  return ahead >= (isMeticulous(section.type) ? 1 : 0) && ahead <= SEQUENCE_WINDOW_PER_MULTIPLIER * detectMultiplier;
}

export function verifyBfdPacket(packet: BfdPacket, key: BfdAuthenticationKey | undefined, lastSequence: number | null): BfdAuthenticationVerdict {
  const { authentication: section } = packet;
  if (key === undefined) return packet.authPresent || section !== undefined ? 'auth-failed' : 'accepted';
  if (!packet.authPresent || section === undefined || section.type !== key.type || section.keyId !== key.keyId) return 'auth-failed';
  if (packet.version !== 1) return 'auth-version';
  if (section.digest.length !== BFD_DIGEST_BYTES[section.type] * 2) return 'auth-length';
  if (!sequenceAcceptable(section, lastSequence, packet.detectMultiplier)) return 'auth-sequence';
  return equalBytes(hexToBytes(section.digest), digestOf(packet, section, key.secret)) ? 'accepted' : 'auth-failed';
}
