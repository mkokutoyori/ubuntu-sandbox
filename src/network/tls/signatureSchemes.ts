import { bytesToHex, hexToBytes } from '@/crypto/encoding';
import { materialToEcPrivate, materialToEcPublic } from '@/crypto/ecc';
import { byteLength, materialToPrivateKey, materialToPublicKey, rsaPssSign, rsaPssVerify, rsaSign, rsaVerify } from '@/crypto/rsa';
import { DIGESTS, pssKeyAllows, type SignatureDigest } from '@/network/pki/signatureAlgorithms';
import { PkiKeyPair, type PkiPrivateKey, type PkiPublicKey } from '@/network/pki/PkiKeyPair';

type Family = 'ecdsa' | 'ed25519' | 'pss-rsae' | 'pss-pss' | 'pkcs1' | 'dsa' | 'ed448';

export interface TlsSignatureScheme {
  readonly name: string;
  readonly family: Family;
  readonly digest: SignatureDigest | null;
  readonly curve?: string;
}

const scheme = (name: string, family: Family, digest: SignatureDigest | null, curve?: string): TlsSignatureScheme =>
  ({ name, family, digest, ...(curve === undefined ? {} : { curve }) });

const SCHEMES: readonly TlsSignatureScheme[] = [
  scheme('ecdsa_secp256r1_sha256', 'ecdsa', 'sha256', 'nistp256'), scheme('ecdsa_secp384r1_sha384', 'ecdsa', 'sha384', 'nistp384'),
  scheme('ecdsa_secp521r1_sha512', 'ecdsa', 'sha512', 'nistp521'), scheme('ed25519', 'ed25519', null), scheme('ed448', 'ed448', null),
  scheme('ecdsa_sha224', 'ecdsa', 'sha224'), scheme('ecdsa_sha1', 'ecdsa', 'sha1'),
  scheme('rsa_pss_rsae_sha256', 'pss-rsae', 'sha256'), scheme('rsa_pss_rsae_sha384', 'pss-rsae', 'sha384'), scheme('rsa_pss_rsae_sha512', 'pss-rsae', 'sha512'),
  scheme('rsa_pss_pss_sha256', 'pss-pss', 'sha256'), scheme('rsa_pss_pss_sha384', 'pss-pss', 'sha384'), scheme('rsa_pss_pss_sha512', 'pss-pss', 'sha512'),
  scheme('rsa_pkcs1_sha256', 'pkcs1', 'sha256'), scheme('rsa_pkcs1_sha384', 'pkcs1', 'sha384'), scheme('rsa_pkcs1_sha512', 'pkcs1', 'sha512'),
  scheme('rsa_pkcs1_sha224', 'pkcs1', 'sha224'), scheme('rsa_pkcs1_sha1', 'pkcs1', 'sha1'),
  scheme('dsa_sha256', 'dsa', 'sha256'), scheme('dsa_sha384', 'dsa', 'sha384'), scheme('dsa_sha512', 'dsa', 'sha512'),
  scheme('dsa_sha224', 'dsa', 'sha224'), scheme('dsa_sha1', 'dsa', 'sha1'),
];

const BY_NAME = new Map(SCHEMES.map((entry) => [entry.name, entry]));

const OPENSSL_ORDER: readonly string[] = [
  'ecdsa_secp256r1_sha256', 'ecdsa_secp384r1_sha384', 'ecdsa_secp521r1_sha512', 'ed25519', 'ed448', 'rsa_pss_pss_sha256', 'rsa_pss_pss_sha384', 'rsa_pss_pss_sha512',
  'rsa_pss_rsae_sha256', 'rsa_pss_rsae_sha384', 'rsa_pss_rsae_sha512', 'rsa_pkcs1_sha256', 'rsa_pkcs1_sha384', 'rsa_pkcs1_sha512', 'ecdsa_sha224', 'ecdsa_sha1',
  'rsa_pkcs1_sha224', 'rsa_pkcs1_sha1', 'dsa_sha224', 'dsa_sha1', 'dsa_sha256', 'dsa_sha384', 'dsa_sha512',
];
const LEVELS_OF_WEAK_DIGESTS: Readonly<Partial<Record<SignatureDigest, number>>> = { sha1: 0, sha224: 2, sha256: 3, sha384: 4 };

export function opensslSignatureSchemes(securityLevel: number): readonly string[] {
  return OPENSSL_ORDER.filter((name) => {
    const digest = BY_NAME.get(name)!.digest;
    return digest === null || securityLevel <= (LEVELS_OF_WEAK_DIGESTS[digest] ?? 5);
  });
}

export const isComputedScheme = (name: string): boolean => BY_NAME.get(name)?.family !== 'ed448';

const UNNAMED_IN_CONFIGURATION: ReadonlySet<string> = new Set(['ecdsa_sha224', 'ecdsa_sha1', 'dsa_sha256', 'dsa_sha384', 'dsa_sha512', 'dsa_sha224', 'dsa_sha1']);

export const signatureSchemeNamed = (name: string): TlsSignatureScheme | undefined => BY_NAME.get(name);

const KEY_WORDS: Readonly<Record<string, readonly Family[]>> = {
  RSA: ['pkcs1'], 'RSA-PSS': ['pss-rsae'], PSS: ['pss-rsae'], DSA: ['dsa'], ECDSA: ['ecdsa'],
};

const digestNamed = (word: string): SignatureDigest | undefined => (/^(sha(1|224|256|384|512)|SHA(1|224|256|384|512))$/.test(word) ? word.toLowerCase() as SignatureDigest : undefined);

function configuredScheme(text: string): string | null {
  const plus = text.indexOf('+');
  if (plus < 0) return BY_NAME.has(text) && !UNNAMED_IN_CONFIGURATION.has(text) ? text : null;
  let families: readonly Family[] | undefined;
  let digest: SignatureDigest | undefined;
  for (const word of [text.slice(0, plus), text.slice(plus + 1)]) {
    if (word in KEY_WORDS) families = KEY_WORDS[word];
    else digest = digestNamed(word);
  }
  if (families === undefined || digest === undefined) return null;
  return SCHEMES.find((entry) => entry.digest === digest && families.includes(entry.family))?.name ?? null;
}

export function parseSignatureSchemes(list: string): string[] | null {
  const names = list.split(':').map((entry) => configuredScheme(entry.trim()));
  if (names.some((name) => name === null) || new Set(names).size < names.length) return null;
  return names as string[];
}

const pssParameters = (digest: SignatureDigest) => ({ digest, pss: { saltLength: DIGESTS[digest].hash.digestSize, maskDigest: digest } });

function fitsRsaKey(key: PkiPublicKey, { family, digest }: TlsSignatureScheme): boolean {
  if (family === 'pkcs1') return key.pss === undefined;
  if (digest === null || (family === 'pss-pss') !== (key.pss !== undefined)) return false;
  const modulus = materialToPublicKey(key.material) ?? materialToPrivateKey(key.material);
  if (modulus === null || byteLength(modulus.n) < 2 * DIGESTS[digest].hash.digestSize + 2) return false;
  return key.pss === undefined || pssKeyAllows(key.pss, pssParameters(digest));
}

const curveOf = (key: PkiPublicKey): string => (materialToEcPublic(key.material) ?? materialToEcPrivate(key.material))?.curve.name ?? 'nistp256';

export function schemeFitsKey(key: PkiPublicKey, name: string, tls13: boolean): boolean {
  const entry = BY_NAME.get(name);
  if (entry === undefined || (tls13 && (entry.family === 'pkcs1' || entry.digest === 'sha1' || entry.digest === 'sha224'))) return false;
  if (key.algorithm === 'rsa') return (entry.family === 'pkcs1' || entry.family === 'pss-rsae' || entry.family === 'pss-pss') && fitsRsaKey(key, entry);
  if (key.algorithm === 'ed25519') return entry.family === 'ed25519';
  if (key.algorithm === 'dsa') return !tls13 && entry.family === 'dsa';
  return key.algorithm === 'ecdsa' && entry.family === 'ecdsa' && (!tls13 || entry.curve === curveOf(key));
}

export function chosenScheme(key: PkiPublicKey, offered: readonly string[], tls13: boolean): string | null {
  return offered.find((name) => schemeFitsKey(key, name, tls13)) ?? null;
}

const ED25519_PREFIX = 'ed25519:';
const pairAlgorithm = (family: 'ecdsa' | 'dsa', digest: SignatureDigest): string => {
  if (family === 'ecdsa') return `ecdsa-with-${digest.toUpperCase()}`;
  return digest === 'sha1' ? 'dsaWithSHA1' : `dsa_with_${digest.toUpperCase()}`;
};

export function signWithScheme(key: PkiPrivateKey, content: Uint8Array, name: string): string | null {
  const { family, digest } = BY_NAME.get(name) ?? {};
  if (family === 'ed25519') return PkiKeyPair.sign(key, content).slice(ED25519_PREFIX.length);
  if (family === undefined || digest === null || digest === undefined) return null;
  if (family === 'ecdsa' || family === 'dsa') return PkiKeyPair.sign(key, content, pairAlgorithm(family, digest));
  const rsa = materialToPrivateKey(key.material);
  if (rsa === null || !fitsRsaKey(key, BY_NAME.get(name)!)) return null;
  const { hash } = DIGESTS[digest];
  return bytesToHex(family === 'pkcs1' ? rsaSign(rsa, content, digest) : rsaPssSign(rsa, content, hash, hash.digestSize));
}

export function verifyWithScheme(key: PkiPublicKey, content: Uint8Array, name: string, signature: string): boolean {
  const entry = BY_NAME.get(name);
  if (entry === undefined || !schemeFitsKey(key, name, false)) return false;
  if (entry.family === 'ed25519') return /^[0-9a-f]{128}$/i.test(signature) && PkiKeyPair.verify(key, content, `${ED25519_PREFIX}${signature}`);
  const digest = entry.digest!;
  if (entry.family === 'ecdsa' || entry.family === 'dsa') return PkiKeyPair.verify(key, content, signature, pairAlgorithm(entry.family, digest));
  const rsa = materialToPublicKey(key.material);
  if (rsa === null || !/^(?:[0-9a-f]{2})+$/i.test(signature)) return false;
  const { hash } = DIGESTS[digest];
  return entry.family === 'pkcs1' ? rsaVerify(rsa, content, hexToBytes(signature), digest) : rsaPssVerify(rsa, content, hexToBytes(signature), hash, hash.digestSize);
}
