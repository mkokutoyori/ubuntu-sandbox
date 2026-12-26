import { Rc4 } from '@/crypto/cipher';
import { dsaPrivateToMaterial, dsaPublicToMaterial, materialToDsaPrivate, materialToDsaPublic } from '@/crypto/dsa';
import { concatBytes, utf8ToBytes } from '@/crypto/encoding';
import { SHA1 } from '@/crypto/hash';
import { bitLength, modPow } from '@/crypto/numbers/primes';
import { beToBig, bigToBe, materialToPrivateKey, materialToPublicKey, modInverse, privateKeyToMaterial, publicKeyToMaterial, rsaFactors } from '@/crypto/rsa';
import type { PkiPrivateKey, PkiPublicKey } from './PkiKeyPair';

const PUBLIC_BLOB = 0x06;
const PRIVATE_BLOB = 0x07;
const BLOB_VERSION = 0x02;
const BLOB_HEADER_LENGTH = 16;
const CLEAR_HEADER_LENGTH = 8;
const RSA_KEY_EXCHANGE = 0x0000a400;
const DSS_SIGNATURE = 0x00002200;
const RSA1 = 0x31415352;
const RSA2 = 0x32415352;
const DSS1 = 0x31535344;
const DSS2 = 0x32535344;
const DSS_SUBPRIME_BITS = 160;
const DSS_SUBPRIME_BYTES = 20;
const DSS_SEED_BYTES = 24;
const LARGEST_RSA_EXPONENT_BITS = 32;

const VAULT_MAGIC = 0xb0b5f11e;
const VAULT_HEADER_LENGTH = 24;
const VAULT_SALT_LENGTH = 16;
const VAULT_KEY_LENGTH = 16;
const WEAK_KEY_LENGTH = 5;
const LARGEST_VAULT_KEY = 102400;
const LARGEST_VAULT_SALT = 10240;
const KEY_EXCHANGE_USE = 1;
const SIGNATURE_USE = 2;

export type VaultLevel = 'none' | 'weak' | 'strong';

const littleEndian = (value: bigint, length: number): Uint8Array => bigToBe(value, length).reverse();
const word = (value: number): Uint8Array => littleEndian(BigInt(value), 4);
const wordAt = (bytes: Uint8Array, at: number): number => new DataView(bytes.buffer, bytes.byteOffset).getUint32(at, true);

const blob = (kind: number, algorithm: number, magic: number, bits: number, ...parts: readonly Uint8Array[]): Uint8Array =>
  concatBytes([Uint8Array.of(kind, BLOB_VERSION, 0, 0), word(algorithm), word(magic), word(bits), ...parts]);

export function publicKeyBlob({ material }: PkiPublicKey): Uint8Array | null {
  const rsa = materialToPublicKey(material);
  if (rsa !== null) {
    const bits = bitLength(rsa.n);
    return bitLength(rsa.e) > LARGEST_RSA_EXPONENT_BITS ? null
      : blob(PUBLIC_BLOB, RSA_KEY_EXCHANGE, RSA1, bits, littleEndian(rsa.e, 4), littleEndian(rsa.n, Math.ceil(bits / 8)));
  }
  const dsa = materialToDsaPublic(material);
  if (dsa === null || bitLength(dsa.q) !== DSS_SUBPRIME_BITS) return null;
  const size = Math.ceil(bitLength(dsa.p) / 8);
  return blob(
    PUBLIC_BLOB, DSS_SIGNATURE, DSS1, bitLength(dsa.p), littleEndian(dsa.p, size), littleEndian(dsa.q, DSS_SUBPRIME_BYTES), littleEndian(dsa.g, size),
    littleEndian(dsa.y, size), new Uint8Array(DSS_SEED_BYTES).fill(0xff),
  );
}

export function privateKeyBlob({ material }: PkiPrivateKey): Uint8Array | null {
  const rsa = materialToPrivateKey(material);
  if (rsa !== null) {
    const { n, e, d } = rsa;
    const factors = rsaFactors(rsa);
    if (bitLength(e) > LARGEST_RSA_EXPONENT_BITS || factors === null) return null;
    const { p, q } = factors;
    const [size, half] = [Math.ceil(bitLength(n) / 8), (bitLength(n) + 15) >> 4];
    const halves = [p, q, d % (p - 1n), d % (q - 1n), modInverse(q, p)];
    return blob(
      PRIVATE_BLOB, RSA_KEY_EXCHANGE, RSA2, bitLength(n), littleEndian(e, 4), littleEndian(n, size), ...halves.map((value) => littleEndian(value, half)), littleEndian(d, size),
    );
  }
  const dsa = materialToDsaPrivate(material);
  if (dsa === null || bitLength(dsa.q) !== DSS_SUBPRIME_BITS) return null;
  const size = Math.ceil(bitLength(dsa.p) / 8);
  return blob(
    PRIVATE_BLOB, DSS_SIGNATURE, DSS2, bitLength(dsa.p), littleEndian(dsa.p, size), littleEndian(dsa.q, DSS_SUBPRIME_BYTES), littleEndian(dsa.g, size),
    littleEndian(dsa.x, DSS_SUBPRIME_BYTES), new Uint8Array(DSS_SEED_BYTES).fill(0xff),
  );
}

export type BlobKey =
  | { readonly kind: 'private'; readonly key: PkiPrivateKey }
  | { readonly kind: 'public'; readonly key: PkiPublicKey };

function integers(bytes: Uint8Array, lengths: readonly number[]): bigint[] | null {
  let at = BLOB_HEADER_LENGTH;
  const values: bigint[] = [];
  for (const length of lengths) {
    if (at + length > bytes.length) return null;
    values.push(beToBig(bytes.slice(at, at + length).reverse()));
    at += length;
  }
  return values;
}

export function keyOfBlob(bytes: Uint8Array): BlobKey | null {
  if (bytes.length < BLOB_HEADER_LENGTH || bytes[1] !== BLOB_VERSION) return null;
  const [kind, magic, bits] = [bytes[0], wordAt(bytes, 8), wordAt(bytes, 12)];
  const [size, half] = [Math.ceil(bits / 8), (bits + 15) >> 4];
  if (kind === PUBLIC_BLOB && magic === RSA1) {
    const [e, n] = integers(bytes, [4, size]) ?? [];
    return n === undefined ? null : { kind: 'public', key: { algorithm: 'rsa', material: publicKeyToMaterial({ n, e }) } };
  }
  if (kind === PRIVATE_BLOB && magic === RSA2) {
    const fields = integers(bytes, [4, size, half, half, half, half, half, size]);
    return fields === null ? null : { kind: 'private', key: { algorithm: 'rsa', material: privateKeyToMaterial({ n: fields[1], e: fields[0], d: fields[7] }) } };
  }
  if (kind === PUBLIC_BLOB && magic === DSS1) {
    const [p, q, g, y] = integers(bytes, [size, DSS_SUBPRIME_BYTES, size, size]) ?? [];
    return y === undefined ? null : { kind: 'public', key: { algorithm: 'dsa', material: dsaPublicToMaterial({ p, q, g, y }) } };
  }
  if (kind === PRIVATE_BLOB && magic === DSS2) {
    const [p, q, g, x] = integers(bytes, [size, DSS_SUBPRIME_BYTES, size, DSS_SUBPRIME_BYTES]) ?? [];
    return x === undefined ? null : { kind: 'private', key: { algorithm: 'dsa', material: dsaPrivateToMaterial({ p, q, g, x, y: modPow(g, x, p) }) } };
  }
  return null;
}

function vaultKey(salt: Uint8Array, passPhrase: string, level: VaultLevel): Uint8Array {
  const key = SHA1.digest(concatBytes([salt, utf8ToBytes(passPhrase)])).slice(0, VAULT_KEY_LENGTH);
  return level === 'weak' ? key.fill(0, WEAK_KEY_LENGTH) : key;
}

const throughCipher = (content: Uint8Array, key: Uint8Array): Uint8Array =>
  concatBytes([content.slice(0, CLEAR_HEADER_LENGTH), new Rc4(key).process(content.slice(CLEAR_HEADER_LENGTH))]);

export function vaultedKey(key: PkiPrivateKey, protection: { readonly level: VaultLevel; readonly passPhrase: string }, random: (length: number) => Uint8Array): Uint8Array | null {
  const content = privateKeyBlob(key);
  if (content === null) return null;
  const { level, passPhrase } = protection;
  const salt = level === 'none' ? new Uint8Array(0) : random(VAULT_SALT_LENGTH);
  const header = [VAULT_MAGIC, 0, key.algorithm === 'rsa' ? KEY_EXCHANGE_USE : SIGNATURE_USE, level === 'none' ? 0 : 1, salt.length, content.length];
  return concatBytes([...header.map(word), salt, level === 'none' ? content : throughCipher(content, vaultKey(salt, passPhrase, level))]);
}

export interface KeyVault { readonly salt: Uint8Array; readonly content: Uint8Array }

export function keyVaultOf(bytes: Uint8Array): KeyVault | null {
  if (bytes.length < VAULT_HEADER_LENGTH || wordAt(bytes, 0) !== VAULT_MAGIC) return null;
  const [encrypted, saltLength, keyLength] = [wordAt(bytes, 12), wordAt(bytes, 16), wordAt(bytes, 20)];
  if (saltLength > LARGEST_VAULT_SALT || keyLength > LARGEST_VAULT_KEY || (encrypted !== 0 && saltLength === 0)) return null;
  const start = VAULT_HEADER_LENGTH + saltLength;
  if (bytes.length < start + keyLength || keyLength < BLOB_HEADER_LENGTH) return null;
  return { salt: bytes.slice(VAULT_HEADER_LENGTH, start), content: bytes.slice(start, start + keyLength) };
}

export function openVault({ salt, content }: KeyVault, passPhrase: string | null): PkiPrivateKey | null {
  const attempts = salt.length === 0 ? [content]
    : passPhrase === null ? [] : (['strong', 'weak'] as const).map((level) => throughCipher(content, vaultKey(salt, passPhrase, level)));
  for (const attempt of attempts) {
    const found = keyOfBlob(attempt);
    if (found?.kind === 'private') return found.key;
  }
  return null;
}

export const isMicrosoftKey = (bytes: Uint8Array): boolean => keyOfBlob(bytes) !== null || keyVaultOf(bytes) !== null;
