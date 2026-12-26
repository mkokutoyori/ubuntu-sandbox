import type { SACryptoKeys } from '../../../ipsec/IPSecTypes';
import type { XfrmAlgorithm } from './XfrmTypes';

interface CipherEntry {
  readonly name: string;
  readonly alias: string | null;
  readonly engine: (keyBits: number) => string;
  readonly keyBits: readonly number[];
}

interface DigestEntry {
  readonly name: string;
  readonly alias: string | null;
  readonly engine: string;
  readonly truncationBits: number;
  readonly fullBits: number;
}

interface AeadEntry {
  readonly name: string;
  readonly engine: (keyBits: number) => string;
  readonly keyBits: readonly number[];
  readonly saltBits: number;
  readonly icvBits: number;
}

const CIPHERS: readonly CipherEntry[] = Object.freeze([
  { name: 'ecb(cipher_null)', alias: 'cipher_null', engine: () => 'null', keyBits: [0] },
  { name: 'cbc(des)', alias: 'des', engine: () => 'des-cbc', keyBits: [64] },
  { name: 'cbc(des3_ede)', alias: 'des3_ede', engine: () => '3des-cbc', keyBits: [192] },
  { name: 'cbc(aes)', alias: 'aes', engine: (bits: number) => `aes-cbc-${bits}`, keyBits: [128, 192, 256] },
]);

const DIGESTS: readonly DigestEntry[] = Object.freeze([
  { name: 'hmac(md5)', alias: 'md5', engine: 'hmac-md5', truncationBits: 96, fullBits: 128 },
  { name: 'hmac(sha1)', alias: 'sha1', engine: 'hmac-sha-1', truncationBits: 96, fullBits: 160 },
  { name: 'hmac(sha256)', alias: 'sha256', engine: 'hmac-sha-256', truncationBits: 96, fullBits: 256 },
  { name: 'hmac(sha384)', alias: null, engine: 'hmac-sha-384', truncationBits: 192, fullBits: 384 },
  { name: 'hmac(sha512)', alias: null, engine: 'hmac-sha-512', truncationBits: 256, fullBits: 512 },
]);

const AEADS: readonly AeadEntry[] = Object.freeze([
  { name: 'rfc4106(gcm(aes))', engine: (bits: number) => `aes-gcm-${bits}`, keyBits: [160, 224, 288], saltBits: 32, icvBits: 128 },
  { name: 'rfc7539esp(chacha20,poly1305)', engine: () => 'chacha20-poly1305', keyBits: [288], saltBits: 32, icvBits: 128 },
]);

const STRONGSWAN_TRUNCATION_BITS: Readonly<Record<string, number>> = Object.freeze({
  'hmac-md5': 96, 'hmac-sha-1': 96, 'hmac-sha-256': 128, 'hmac-sha-384': 192, 'hmac-sha-512': 256,
});

export type XfrmAlgorithmFault = 'unknown' | 'invalid';

export interface RequestedAlgorithms {
  readonly cipher: { readonly name: string; readonly key: string } | null;
  readonly digest: { readonly name: string; readonly key: string; readonly truncationBits: number | null } | null;
  readonly aead: { readonly name: string; readonly key: string; readonly icvBits: number } | null;
}

const bitsOf = (hexKey: string): number => hexKey.length * 4;

function named<T extends { readonly name: string; readonly alias?: string | null }>(table: readonly T[], name: string): T | undefined {
  return table.find(entry => entry.name === name || (entry.alias !== undefined && entry.alias !== null && entry.alias === name));
}

export function resolveAlgorithms(
  requested: RequestedAlgorithms,
): { readonly algorithms: XfrmAlgorithm[]; readonly keys: SACryptoKeys } | XfrmAlgorithmFault {
  const algorithms: XfrmAlgorithm[] = [];
  const keys: SACryptoKeys = {
    espEncAlgorithm: 'null', espEncKey: '', espEncKeyLength: 0,
    espAuthAlgorithm: 'none', espAuthKey: '', espAuthKeyLength: 0,
    ahAuthAlgorithm: 'none', ahAuthKey: '', ahAuthKeyLength: 0,
  };
  if (requested.digest !== null) {
    const entry = named(DIGESTS, requested.digest.name);
    if (entry === undefined) return 'unknown';
    const truncationBits = requested.digest.truncationBits ?? entry.truncationBits;
    if (truncationBits > entry.fullBits) return 'invalid';
    keys.espAuthAlgorithm = entry.engine;
    keys.espAuthKey = requested.digest.key;
    keys.espAuthKeyLength = bitsOf(requested.digest.key);
    algorithms.push({ kind: 'auth-trunc', name: entry.name, key: requested.digest.key, truncationBits });
  }
  if (requested.aead !== null) {
    const entry = AEADS.find(candidate => candidate.name === requested.aead?.name);
    if (entry === undefined || entry.icvBits !== requested.aead.icvBits) return 'unknown';
    if (!entry.keyBits.includes(bitsOf(requested.aead.key))) return 'invalid';
    const saltDigits = entry.saltBits / 4;
    keys.espEncKey = requested.aead.key.slice(0, -saltDigits);
    keys.espEncSalt = requested.aead.key.slice(-saltDigits);
    keys.espEncKeyLength = bitsOf(keys.espEncKey);
    keys.espEncAlgorithm = entry.engine(keys.espEncKeyLength);
    algorithms.push({ kind: 'aead', name: entry.name, key: requested.aead.key, icvBits: entry.icvBits });
  }
  if (requested.cipher !== null) {
    const entry = named(CIPHERS, requested.cipher.name);
    if (entry === undefined) return 'unknown';
    if (!entry.keyBits.includes(bitsOf(requested.cipher.key))) return 'invalid';
    keys.espEncKey = requested.cipher.key;
    keys.espEncKeyLength = bitsOf(requested.cipher.key);
    keys.espEncAlgorithm = entry.engine(keys.espEncKeyLength);
    algorithms.push({ kind: 'enc', name: entry.name, key: requested.cipher.key });
  }
  return { algorithms, keys };
}

export function algorithmsOfKeys(keys: SACryptoKeys): XfrmAlgorithm[] {
  const algorithms: XfrmAlgorithm[] = [];
  const digest = DIGESTS.find(entry => entry.engine === keys.espAuthAlgorithm);
  if (digest !== undefined) {
    algorithms.push({
      kind: 'auth-trunc', name: digest.name, key: keys.espAuthKey,
      truncationBits: STRONGSWAN_TRUNCATION_BITS[digest.engine] ?? digest.truncationBits,
    });
  }
  const aead = AEADS.find(entry => entry.engine(keys.espEncKeyLength) === keys.espEncAlgorithm);
  if (aead !== undefined) {
    algorithms.push({ kind: 'aead', name: aead.name, key: `${keys.espEncKey}${keys.espEncSalt ?? ''}`, icvBits: aead.icvBits });
    return algorithms;
  }
  const cipher = CIPHERS.find(entry => entry.engine(keys.espEncKeyLength) === keys.espEncAlgorithm);
  if (cipher !== undefined) algorithms.push({ kind: 'enc', name: cipher.name, key: keys.espEncKey });
  return algorithms;
}
