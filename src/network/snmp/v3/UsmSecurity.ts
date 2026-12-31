import { AES_BLOCK_SIZE, createAesDecryptor, createAesEncryptor } from '@/crypto/cipher/aes';
import { createModeTransform, type Direction } from '@/crypto/cipher/blockModes';
import { DES_BLOCK_SIZE, desCbcDecrypt, desCbcEncrypt, tripleDesCbcDecrypt, tripleDesCbcEncrypt } from '@/crypto/cipher/des';
import { concatBytes, equalBytes } from '@/crypto/encoding';
import { hmac } from '@/crypto/mac/hmac';
import { systemRandom } from '@/crypto/random';
import { authProfile, type UsmLocalizedKeys, type UsmPrivProtocol } from './UsmKeys';
import {
  decodeScopedPdu, encodeScopedPdu, encodeSnmpV3Message, type ScopedPdu, type SnmpV3Message, type UsmSecurityLevel,
} from './SnmpV3Message';

const SALT_LENGTH = 8;

interface BlockPrivacy {
  readonly keyLength: number;
  encrypt(key: Uint8Array, iv: Uint8Array, data: Uint8Array): Uint8Array;
  decrypt(key: Uint8Array, iv: Uint8Array, data: Uint8Array): Uint8Array;
}

const BLOCK_PRIVACY: Partial<Readonly<Record<UsmPrivProtocol, BlockPrivacy>>> = Object.freeze({
  des: { keyLength: 8, encrypt: desCbcEncrypt, decrypt: desCbcDecrypt },
  '3des': { keyLength: 24, encrypt: tripleDesCbcEncrypt, decrypt: tripleDesCbcDecrypt },
});

export interface EngineClock {
  readonly boots: number;
  readonly time: number;
}

export interface OutgoingV3 {
  readonly messageId: number;
  readonly level: UsmSecurityLevel;
  readonly reportable: boolean;
  readonly engineId: Uint8Array;
  readonly clock: EngineClock;
  readonly userName: string;
  readonly scoped: ScopedPdu;
}

function bigEndian32(value: number): Uint8Array {
  return Uint8Array.of(value >>> 24, value >>> 16, value >>> 8, value);
}

function aesCfb(direction: Direction, key: Uint8Array, clock: EngineClock, salt: Uint8Array, data: Uint8Array): Uint8Array {
  const primitive = { blockSize: AES_BLOCK_SIZE, encrypt: createAesEncryptor(key), decrypt: createAesDecryptor(key) };
  return createModeTransform('cfb', primitive, direction, concatBytes([bigEndian32(clock.boots), bigEndian32(clock.time), salt])).update(data);
}

function initialVector(cipher: BlockPrivacy, key: Uint8Array, salt: Uint8Array): Uint8Array {
  return salt.map((octet, index) => octet ^ key[cipher.keyLength + index]);
}

function encrypt(protocol: UsmPrivProtocol, key: Uint8Array, clock: EngineClock, salt: Uint8Array, plain: Uint8Array): Uint8Array {
  const cipher = BLOCK_PRIVACY[protocol];
  if (cipher === undefined) return aesCfb('encrypt', key, clock, salt, plain);
  const padded = new Uint8Array(Math.ceil(plain.length / DES_BLOCK_SIZE) * DES_BLOCK_SIZE);
  padded.set(plain);
  return cipher.encrypt(key.slice(0, cipher.keyLength), initialVector(cipher, key, salt), padded);
}

function decrypt(protocol: UsmPrivProtocol, key: Uint8Array, clock: EngineClock, salt: Uint8Array, data: Uint8Array): Uint8Array | null {
  if (salt.length !== SALT_LENGTH) return null;
  const cipher = BLOCK_PRIVACY[protocol];
  if (cipher === undefined) return aesCfb('decrypt', key, clock, salt, data);
  if (data.length === 0 || data.length % DES_BLOCK_SIZE !== 0) return null;
  return cipher.decrypt(key.slice(0, cipher.keyLength), initialVector(cipher, key, salt), data);
}

function digestOf(message: SnmpV3Message, keys: UsmLocalizedKeys): Uint8Array | null {
  if (keys.auth === undefined) return null;
  const { hash, macLength } = authProfile(keys.auth.protocol);
  const blank: SnmpV3Message = { ...message, security: { ...message.security, authParameters: new Uint8Array(macLength) } };
  return hmac(hash, keys.auth.key, encodeSnmpV3Message(blank)).slice(0, macLength);
}

export function protect(outgoing: OutgoingV3, keys: UsmLocalizedKeys): SnmpV3Message | null {
  const { level, clock, scoped } = outgoing;
  let data: SnmpV3Message['data'] = { kind: 'plain', scoped };
  let privParameters = new Uint8Array(0);
  if (level === 'auth-priv') {
    if (keys.priv === undefined) return null;
    privParameters = Uint8Array.from(systemRandom(SALT_LENGTH));
    data = { kind: 'encrypted', octets: encrypt(keys.priv.protocol, keys.priv.key, clock, privParameters, encodeScopedPdu(scoped)) };
  }
  const unsigned: SnmpV3Message = {
    type: 'snmp-v3', messageId: outgoing.messageId, level, reportable: outgoing.reportable,
    security: {
      engineId: outgoing.engineId, engineBoots: clock.boots, engineTime: clock.time, userName: outgoing.userName,
      authParameters: new Uint8Array(0), privParameters,
    },
    data,
  };
  if (level === 'no-auth-no-priv') return unsigned;
  const digest = digestOf(unsigned, keys);
  return digest === null ? null : { ...unsigned, security: { ...unsigned.security, authParameters: digest } };
}

export function isAuthentic(message: SnmpV3Message, keys: UsmLocalizedKeys): boolean {
  const digest = digestOf(message, keys);
  return digest !== null && equalBytes(digest, message.security.authParameters);
}

export type ScopedPduReading =
  | { readonly kind: 'read'; readonly scoped: ScopedPdu }
  | { readonly kind: 'undecipherable' }
  | { readonly kind: 'malformed' };

export function readScopedPdu(message: SnmpV3Message, keys: UsmLocalizedKeys): ScopedPduReading {
  if (message.data.kind === 'plain') return { kind: 'read', scoped: message.data.scoped };
  if (keys.priv === undefined) return { kind: 'undecipherable' };
  const { security } = message;
  const plain = decrypt(keys.priv.protocol, keys.priv.key, { boots: security.engineBoots, time: security.engineTime }, security.privParameters, message.data.octets);
  if (plain === null) return { kind: 'undecipherable' };
  const scoped = decodeScopedPdu(plain);
  return scoped === null ? { kind: 'malformed' } : { kind: 'read', scoped };
}
