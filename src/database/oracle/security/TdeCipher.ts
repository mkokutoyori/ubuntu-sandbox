import { AES_FAMILY, ARIA_FAMILY, SEED_FAMILY, TRIPLE_DES_FAMILY, type BlockCipherFamily } from '@/crypto/cipher/blockCiphers';
import { createModeTransform, pkcs7Pad, pkcs7Unpad, type Direction } from '@/crypto/cipher/blockModes';
import { base64ToBytes, bytesToBase64, bytesToHex, bytesToUtf8, hexToBytes, utf8ToBytes } from '@/crypto/encoding';
import { systemRandom } from '@/crypto/random';

interface TdeAlgorithm {
  readonly family: BlockCipherFamily;
  readonly keyBytes: number;
  readonly columnLabel: string;
}

const ALGORITHMS: Readonly<Record<string, TdeAlgorithm>> = {
  AES128: { family: AES_FAMILY, keyBytes: 16, columnLabel: 'AES 128 bits key' },
  AES192: { family: AES_FAMILY, keyBytes: 24, columnLabel: 'AES 192 bits key' },
  AES256: { family: AES_FAMILY, keyBytes: 32, columnLabel: 'AES 256 bits key' },
  '3DES168': { family: TRIPLE_DES_FAMILY, keyBytes: 24, columnLabel: '3 Key Triple DES 168 bits key' },
  ARIA128: { family: ARIA_FAMILY, keyBytes: 16, columnLabel: 'ARIA 128 bits key' },
  ARIA192: { family: ARIA_FAMILY, keyBytes: 24, columnLabel: 'ARIA 192 bits key' },
  ARIA256: { family: ARIA_FAMILY, keyBytes: 32, columnLabel: 'ARIA 256 bits key' },
  SEED128: { family: SEED_FAMILY, keyBytes: 16, columnLabel: 'SEED 128 bits key' },
};

export const DEFAULT_TABLESPACE_ALGORITHM = 'AES128';
export const DEFAULT_COLUMN_ALGORITHM = 'AES192';
const WRAPPING_BLOCK_BYTES = 16;

export interface WrappedKey {
  readonly algorithm: string;
  readonly masterKeyId: string;
  readonly wrapped: string;
}

export interface SealedData {
  readonly key: WrappedKey;
  readonly iv: string;
  readonly data: string;
}

export interface MasterKeyRing {
  masterKey(id: string): Uint8Array | null;
}

export function knownTdeAlgorithm(name: string): string | null {
  const wanted = name.toUpperCase();
  return Object.keys(ALGORITHMS).includes(wanted) ? wanted : null;
}

export function columnAlgorithmLabel(name: string): string { return ALGORITHMS[name]?.columnLabel ?? name; }

function throughMasterKey(master: Uint8Array, key: Uint8Array, direction: Direction): Uint8Array {
  return createModeTransform('ecb', AES_FAMILY.create(master), direction, new Uint8Array(WRAPPING_BLOCK_BYTES)).update(key);
}

function wrapped(algorithm: string, masterKeyId: string, master: Uint8Array, padded: Uint8Array): WrappedKey {
  return { algorithm, masterKeyId, wrapped: bytesToHex(throughMasterKey(master, padded, 'encrypt')).toUpperCase() };
}

export function createDataKey(algorithm: string, masterKeyId: string, master: Uint8Array): WrappedKey {
  const blocks = Math.ceil(ALGORITHMS[algorithm].keyBytes / WRAPPING_BLOCK_BYTES);
  return wrapped(algorithm, masterKeyId, master, systemRandom(blocks * WRAPPING_BLOCK_BYTES));
}

export function rewrapDataKey(key: WrappedKey, ring: MasterKeyRing, masterKeyId: string, master: Uint8Array): WrappedKey | null {
  const former = ring.masterKey(key.masterKeyId);
  return former === null ? null : wrapped(key.algorithm, masterKeyId, master, throughMasterKey(former, hexToBytes(key.wrapped), 'decrypt'));
}

function cipherOf(key: WrappedKey, master: Uint8Array, direction: Direction, iv: Uint8Array) {
  const { family, keyBytes } = ALGORITHMS[key.algorithm];
  return createModeTransform('cbc', family.create(throughMasterKey(master, hexToBytes(key.wrapped), 'decrypt').slice(0, keyBytes)), direction, iv);
}

export function seal(text: string, key: WrappedKey, ring: MasterKeyRing): SealedData | null {
  const master = ring.masterKey(key.masterKeyId);
  if (master === null) return null;
  const { blockSize } = ALGORITHMS[key.algorithm].family;
  const iv = systemRandom(blockSize);
  return { key, iv: bytesToHex(iv), data: bytesToBase64(cipherOf(key, master, 'encrypt', iv).update(pkcs7Pad(utf8ToBytes(text), blockSize))) };
}

export function unseal(sealed: SealedData, ring: MasterKeyRing): string | null {
  const master = ring.masterKey(sealed.key.masterKeyId);
  if (master === null) return null;
  const { blockSize } = ALGORITHMS[sealed.key.algorithm].family;
  return bytesToUtf8(pkcs7Unpad(cipherOf(sealed.key, master, 'decrypt', hexToBytes(sealed.iv)).update(base64ToBytes(sealed.data)), blockSize));
}
