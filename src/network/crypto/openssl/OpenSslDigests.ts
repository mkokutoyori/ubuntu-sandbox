import {
  blake2b, blake2s, MD5, SHA1, SHA224, SHA256, SHA384, SHA512, SHA512_224, SHA512_256, SHA3_224, SHA3_256, SHA3_384, SHA3_512,
  md4, md5, ripemd160, sha1, shake, sm3, whirlpool, type HashAlgorithm,
} from '@/crypto/hash';
import type { RsaDigestName } from '@/crypto/rsa';
import type { QueuedError } from './OpenSslErrorQueue';
import { DIGEST_INITIALIZATION, fetchUnsupported } from './OpenSslErrorQueue';
import { providerIsActive } from './OpenSslProviders';
import { ownEntry } from './ownEntry';

export interface OpenSslDigest {
  readonly name: string;
  readonly label: string;
  readonly hash: HashAlgorithm;
  readonly rsaName: RsaDigestName | null;
  readonly provider?: 'legacy';
  readonly extend?: (input: Uint8Array, bytes: number) => Uint8Array;
}

function md5Sha1(input: Uint8Array): Uint8Array {
  const out = new Uint8Array(36);
  out.set(md5(input), 0);
  out.set(sha1(input), 16);
  return out;
}

const plain = (blockSize: number, digestSize: number, digest: (input: Uint8Array) => Uint8Array): HashAlgorithm => ({ blockSize, digestSize, digest });

const DIGEST_LIST: readonly OpenSslDigest[] = [
  { name: 'md5', label: 'MD5', hash: MD5, rsaName: 'md5' },
  { name: 'md5-sha1', label: 'MD5-SHA1', hash: plain(64, 36, md5Sha1), rsaName: 'md5sha1' },
  { name: 'sha1', label: 'SHA1', hash: SHA1, rsaName: 'sha1' },
  { name: 'sha224', label: 'SHA2-224', hash: SHA224, rsaName: 'sha224' },
  { name: 'sha256', label: 'SHA2-256', hash: SHA256, rsaName: 'sha256' },
  { name: 'sha384', label: 'SHA2-384', hash: SHA384, rsaName: 'sha384' },
  { name: 'sha512', label: 'SHA2-512', hash: SHA512, rsaName: 'sha512' },
  { name: 'sha512-224', label: 'SHA2-512/224', hash: SHA512_224, rsaName: 'sha512-224' },
  { name: 'sha512-256', label: 'SHA2-512/256', hash: SHA512_256, rsaName: 'sha512-256' },
  { name: 'sha3-224', label: 'SHA3-224', hash: SHA3_224, rsaName: 'sha3-224' },
  { name: 'sha3-256', label: 'SHA3-256', hash: SHA3_256, rsaName: 'sha3-256' },
  { name: 'sha3-384', label: 'SHA3-384', hash: SHA3_384, rsaName: 'sha3-384' },
  { name: 'sha3-512', label: 'SHA3-512', hash: SHA3_512, rsaName: 'sha3-512' },
  { name: 'shake128', label: 'SHAKE-128', hash: plain(168, 16, (input) => shake(128, input)), rsaName: null, extend: (input, bytes) => shake(128, input, bytes) },
  { name: 'shake256', label: 'SHAKE-256', hash: plain(136, 32, (input) => shake(256, input)), rsaName: null, extend: (input, bytes) => shake(256, input, bytes) },
  { name: 'blake2b512', label: 'BLAKE2B-512', hash: plain(128, 64, (input) => blake2b(input)), rsaName: null },
  { name: 'blake2s256', label: 'BLAKE2S-256', hash: plain(64, 32, (input) => blake2s(input)), rsaName: null },
  { name: 'md4', label: 'MD4', hash: plain(64, 16, md4), rsaName: 'md4', provider: 'legacy' },
  { name: 'ripemd160', label: 'RIPEMD-160', hash: plain(64, 20, ripemd160), rsaName: 'ripemd160', provider: 'legacy' },
  { name: 'whirlpool', label: 'WHIRLPOOL', hash: plain(64, 64, whirlpool), rsaName: null, provider: 'legacy' },
  { name: 'sm3', label: 'SM3', hash: plain(64, 32, sm3), rsaName: null },
];

const BY_NAME: ReadonlyMap<string, OpenSslDigest> = new Map(DIGEST_LIST.flatMap((digest) => [
  [digest.name, digest] as const, [digest.label.toLowerCase(), digest] as const,
]));

const ALIASES: Readonly<Record<string, string>> = { rmd160: 'ripemd160', ripemd: 'ripemd160' };

const FETCH_NAMES: Readonly<Record<string, string>> = {
  md4: 'MD4 : 88', ripemd160: 'RIPEMD160 : 99', whirlpool: 'whirlpool : 97', md5: 'MD5 : 100', 'md5-sha1': 'MD5-SHA1 : 98', sha1: 'SHA1 : 94', sha224: 'SHA224 : 101',
  sha256: 'SHA256 : 93', sha384: 'SHA384 : 89', sha512: 'SHA512 : 90', 'sha512-224': 'SHA512-224 : 91', 'sha512-256': 'SHA512-256 : 103', 'sha3-224': 'SHA3-224 : 87',
  'sha3-256': 'SHA3-256 : 86', 'sha3-384': 'SHA3-384 : 95', 'sha3-512': 'SHA3-512 : 83', shake128: 'SHAKE128 : 96', shake256: 'SHAKE256 : 92', blake2b512: 'BLAKE2b512 : 102',
  blake2s256: 'BLAKE2s256 : 84', sm3: 'SM3 : 85',
};

export const DIGEST_COMMANDS: ReadonlySet<string> = new Set(DIGEST_LIST.map((digest) => digest.name));

function knownDigest(name: string): OpenSslDigest | null {
  const lowered = name.toLowerCase();
  return BY_NAME.get(ownEntry(ALIASES, lowered) ?? lowered) ?? null;
}

export function findDigest(name: string): OpenSslDigest | null {
  const digest = knownDigest(name);
  return digest !== null && providerIsActive(digest.provider ?? 'default') ? digest : null;
}

export function unavailableDigestErrors(name: string): readonly QueuedError[] | null {
  const digest = knownDigest(name);
  return digest === null || findDigest(name) !== null ? null : [fetchUnsupported(FETCH_NAMES[digest.name], ''), DIGEST_INITIALIZATION];
}

export function digestFetchFailure(name: string): QueuedError {
  const digest = knownDigest(name);
  return fetchUnsupported(`${name} : ${digest === null ? 0 : FETCH_NAMES[digest.name].split(' : ')[1]}`, '<null>');
}

export const SUPPORTED_DIGEST_NAMES: readonly string[] = [
  'blake2b512', 'blake2s256', 'md4', 'md5', 'md5-sha1', 'ripemd', 'ripemd160', 'rmd160', 'sha1', 'sha224', 'sha256',
  'sha3-224', 'sha3-256', 'sha3-384', 'sha3-512', 'sha384', 'sha512', 'sha512-224', 'sha512-256', 'shake128', 'shake256',
  'sm3', 'ssl3-md5', 'ssl3-sha1', 'whirlpool',
];
