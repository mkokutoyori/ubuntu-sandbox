/**
 * RSA réel : génération de clés, PKCS#1 v1.5 et signature sur SHA-256
 * (RFC 8017 §8.2, §9.2).
 *
 * Étage 4. Une clé était `pub:<graine>` / `priv:<graine>` — la même
 * graine des deux côtés — et la « signature » une empreinte FNV-1a dont
 * la vérification reconstituait le matériel privé à partir du public.
 * Autrement dit, quiconque tenait la clé publique pouvait forger. Ici il
 * y a un vrai module, une vraie exponentiation modulaire, et vérifier ne
 * donne aucun moyen de signer.
 *
 * Ce que ce fichier N'EST PAS, écrit ici pour que personne ne s'y trompe :
 * ce n'est pas à temps constant, la génération de premiers n'emploie pas
 * de crible sophistiqué, et le module par défaut est petit (voir
 * `DEFAULT_MODULUS_BITS`). C'est de l'arithmétique juste, pas une
 * bibliothèque de sécurité — rien de ce qui sort d'ici ne doit protéger
 * quoi que ce soit de réel.
 *
 * La taille par défaut est un choix MESURÉ, pas une facilité : une clé de
 * 2048 bits coûte en moyenne 190 ms à fabriquer en JavaScript, et la
 * suite de tests de ce dépôt en génère plus de deux mille — six minutes
 * d'attente pour des clés dont aucun test ne regarde la taille.
 * À 1024 bits la même clé coûte 42 ms, et 1024 est le plancher du niveau de
 * sécurité 1 d'OpenSSL (80 bits) : en dessous, une pile TLS refuse la clé.
 * La taille demandée est toujours honorée (`openssl genrsa 2048` fabrique
 * un vrai module de 2048 bits) ; seules les clés dont personne n'a
 * précisé la taille prennent la petite.
 */

import {
  MD4, MD5, RIPEMD160, SHA1, SHA224, SHA256, SHA384, SHA512, SHA512_224, SHA512_256, SHA3_224, SHA3_256, SHA3_384, SHA3_512, type HashAlgorithm,
} from '@/crypto/hash';
import { bytesToHex, hexToBytes } from '@/crypto/encoding';
import { bitLength, defaultRandom, generatePrime, modPow, type PrimeGenerationEvent, type PrimeSearch, type RandomBytes } from '../numbers/primes';

export { bitLength, defaultRandom, isProbablePrime, modPow, type PrimeGenerationEvent, type RandomBytes } from '../numbers/primes';

/** Voir l'en-tête : mesuré, pas choisi par confort. */
export const DEFAULT_MODULUS_BITS = 1024;

/** Le e usuel, 2^16 + 1 (RFC 8017 §3.1 le recommande). */
export const PUBLIC_EXPONENT = 65537n;

export interface RsaPublicKey { readonly n: bigint; readonly e: bigint }
export interface RsaPrivateKey {
  readonly n: bigint;
  readonly e: bigint;
  readonly d: bigint;
  readonly p?: bigint;
  readonly q?: bigint;
  readonly others?: readonly bigint[];
}

function egcd(a: bigint, b: bigint): { g: bigint; x: bigint; y: bigint } {
  if (b === 0n) return { g: a, x: 1n, y: 0n };
  const r = egcd(b, a % b);
  return { g: r.g, x: r.y, y: r.x - (a / b) * r.y };
}

export function modInverse(a: bigint, m: bigint): bigint {
  const { g, x } = egcd(a % m, m);
  if (g !== 1n) throw new Error('RSA: no modular inverse');
  return ((x % m) + m) % m;
}

export interface RsaKeyPair {
  readonly publicKey: RsaPublicKey;
  readonly privateKey: RsaPrivateKey;
}

export interface RsaKeyShape { readonly exponent?: bigint; readonly primes?: number }

const REGENERATION_LIMIT = 4;
const PRIME_COUNT_LIMITS: readonly (readonly [number, number])[] = [[1024, 2], [4096, 3], [8192, 4]];

export const largestPrimeCount = (bits: number): number => PRIME_COUNT_LIMITS.find(([limit]) => bits < limit)?.[1] ?? 5;

function drawFactors(bits: number, sizes: readonly number[], search: PrimeSearch): bigint[] | null {
  const factors: bigint[] = [];
  let [product, productBits, retries] = [1n, 0, 0];
  while (factors.length < sizes.length) {
    const size = sizes[factors.length];
    const prime = generatePrime(size, search);
    if (factors.includes(prime)) continue;
    const leading = factors.length === 0 ? 0n : (product * prime) >> BigInt(productBits + size - 4);
    if (factors.length > 0 && (leading < 9n || leading > 15n)) {
      search.progress?.(2);
      if (retries++ === REGENERATION_LIMIT) return null;
      continue;
    }
    search.progress?.(3);
    factors.push(prime);
    [product, productBits, retries] = [product * prime, productBits + size, 0];
  }
  return bitLength(product) === bits ? factors : null;
}

export function generateRsaKeyPair(
  bits: number = DEFAULT_MODULUS_BITS, random: RandomBytes = defaultRandom, progress?: (event: PrimeGenerationEvent) => void,
  { exponent: e = PUBLIC_EXPONENT, primes = 2 }: RsaKeyShape = {},
): RsaKeyPair {
  if (!Number.isInteger(bits) || bits < 512) throw new RangeError('RSA: modulus must be at least 512 bits');
  const sizes = Array.from({ length: primes }, (_, index) => Math.floor(bits / primes) + (index < bits % primes ? 1 : 0));
  const search: PrimeSearch = { random, progress, accepts: (candidate) => candidate % e !== 0n && greatestCommonDivisor(candidate - 1n, e) === 1n };
  for (;;) {
    const factors = drawFactors(bits, sizes, search);
    if (factors === null) continue;
    const n = factors.reduce((product, prime) => product * prime, 1n);
    const [first, second, ...others] = factors;
    const [p, q] = first > second ? [first, second] : [second, first];
    const d = modInverse(e, factors.reduce((totient, prime) => totient * (prime - 1n), 1n));
    return { publicKey: { n, e }, privateKey: { n, e, d, p, q, ...(others.length === 0 ? {} : { others }) } };
  }
}

export function greatestCommonDivisor(a: bigint, b: bigint): bigint {
  let [x, y] = [a, b];
  while (y !== 0n) [x, y] = [y, x % y];
  return x;
}

export interface FurtherPrime { readonly prime: bigint; readonly exponent: bigint; readonly coefficient: bigint }
export interface RsaFactors { readonly p: bigint; readonly q: bigint; readonly further: readonly FurtherPrime[] }

function twoFactors({ n, e, d }: RsaPrivateKey): readonly [bigint, bigint] | null {
  const multiple = e * d - 1n;
  let [odd, twos] = [multiple, 0];
  while (odd > 0n && (odd & 1n) === 0n) { odd >>= 1n; twos++; }
  for (let base = 2n; base < 200n; base++) {
    let root = modPow(base, odd, n);
    if (root === 1n || root === n - 1n) continue;
    for (let step = 1; step <= twos; step++) {
      const square = (root * root) % n;
      if (square === 1n) {
        const factor = greatestCommonDivisor(root - 1n, n);
        if (factor !== 1n && factor !== n) return factor > n / factor ? [factor, n / factor] : [n / factor, factor];
        break;
      }
      if (square === n - 1n) break;
      root = square;
    }
  }
  return null;
}

export function rsaFactors(key: RsaPrivateKey): RsaFactors | null {
  const [p, q] = key.p !== undefined && key.q !== undefined ? [key.p, key.q] : twoFactors(key) ?? [0n, 0n];
  const others = key.others ?? [];
  if (others.reduce((product, prime) => product * prime, p * q) !== key.n) return null;
  let product = p * q;
  const further = others.map((prime) => {
    const entry = { prime, exponent: key.d % (prime - 1n), coefficient: modInverse(product, prime) };
    product *= prime;
    return entry;
  });
  return { p, q, further };
}

export function byteLength(n: bigint): number {
  return Math.ceil(bitLength(n) / 8);
}

export function bigToBe(n: bigint, length: number): Uint8Array {
  const out = new Uint8Array(length);
  let v = n;
  for (let i = length - 1; i >= 0; i--) { out[i] = Number(v & 0xffn); v >>= 8n; }
  return out;
}

export function beToBig(bytes: Uint8Array): bigint {
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  return n;
}

export type RsaDigestName =
  | 'md4' | 'ripemd160' | 'md5' | 'sha1' | 'sha224' | 'sha256' | 'sha384' | 'sha512' | 'sha512-224' | 'sha512-256'
  | 'sha3-224' | 'sha3-256' | 'sha3-384' | 'sha3-512' | 'md5sha1';

export type RsaSignatureHash = RsaDigestName;

const NIST_HASH_ARC = [0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02];

const DIGEST_OID_CONTENT: Readonly<Record<Exclude<RsaDigestName, 'md5sha1'>, readonly number[]>> = {
  md4: [0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x02, 0x03],
  ripemd160: [0x2b, 0x24, 0x03, 0x02, 0x01],
  md5: [0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x02, 0x05],
  sha1: [0x2b, 0x0e, 0x03, 0x02, 0x1a],
  sha256: [...NIST_HASH_ARC, 0x01], sha384: [...NIST_HASH_ARC, 0x02], sha512: [...NIST_HASH_ARC, 0x03],
  sha224: [...NIST_HASH_ARC, 0x04], 'sha512-224': [...NIST_HASH_ARC, 0x05], 'sha512-256': [...NIST_HASH_ARC, 0x06],
  'sha3-224': [...NIST_HASH_ARC, 0x07], 'sha3-256': [...NIST_HASH_ARC, 0x08],
  'sha3-384': [...NIST_HASH_ARC, 0x09], 'sha3-512': [...NIST_HASH_ARC, 0x0a],
};

export function rsaDigestInfo(name: RsaDigestName, digest: Uint8Array): Uint8Array {
  if (name === 'md5sha1') return digest;
  const oid = DIGEST_OID_CONTENT[name];
  const algorithm = [0x06, oid.length, ...oid, 0x05, 0x00];
  const body = [0x30, algorithm.length, ...algorithm, 0x04, digest.length, ...digest];
  return Uint8Array.from([0x30, body.length, ...body]);
}

const DIGESTS: Readonly<Record<Exclude<RsaDigestName, 'md5sha1'>, HashAlgorithm>> = {
  md4: MD4, ripemd160: RIPEMD160, md5: MD5, sha1: SHA1, sha224: SHA224, sha256: SHA256, sha384: SHA384, sha512: SHA512, 'sha512-224': SHA512_224, 'sha512-256': SHA512_256,
  'sha3-224': SHA3_224, 'sha3-256': SHA3_256, 'sha3-384': SHA3_384, 'sha3-512': SHA3_512,
};

function digestInfoOf(message: Uint8Array, hash: RsaSignatureHash): Uint8Array {
  if (hash !== 'md5sha1') return rsaDigestInfo(hash, DIGESTS[hash].digest(message));
  const raw = new Uint8Array(36);
  raw.set(MD5.digest(message), 0);
  raw.set(SHA1.digest(message), 16);
  return rsaDigestInfo(hash, raw);
}

function padType1(t: Uint8Array, emLen: number): Uint8Array {
  if (emLen < t.length + 11) throw new RangeError('RSA: intended encoded message length too short');
  const em = new Uint8Array(emLen);
  em[1] = 0x01;
  em.fill(0xff, 2, emLen - t.length - 1);
  em.set(t, emLen - t.length);
  return em;
}

export function rsaPrivateEncryptType1(key: RsaPrivateKey, block: Uint8Array): Uint8Array {
  const k = byteLength(key.n);
  return bigToBe(modPow(beToBig(padType1(block, k)), key.d, key.n), k);
}

export function rsaPublicDecryptType1(key: RsaPublicKey, signature: Uint8Array): Uint8Array | null {
  const k = byteLength(key.n);
  const s = beToBig(signature);
  if (signature.length !== k || s >= key.n) return null;
  const em = bigToBe(modPow(s, key.e, key.n), k);
  if (em[0] !== 0x00 || em[1] !== 0x01) return null;
  let i = 2;
  while (i < k && em[i] === 0xff) i++;
  return i < 10 || i === k || em[i] !== 0x00 ? null : em.slice(i + 1);
}

/**
 * `EMSA-PKCS1-v1_5` (§9.2) : `0x00 || 0x01 || PS || 0x00 || T`, où PS est
 * du 0xFF et fait au moins huit octets. Le bourrage n'est pas décoratif —
 * c'est lui qui empêche une signature d'être réutilisée pour un autre
 * condensé de même valeur numérique.
 */
export function emsaPkcs1V15(
  message: Uint8Array, emLen: number, hash: RsaSignatureHash = 'sha256',
): Uint8Array {
  return padType1(digestInfoOf(message, hash), emLen);
}

/** `RSASSA-PKCS1-V1_5-SIGN` (§8.2.1). */
export function rsaSign(
  key: RsaPrivateKey, message: Uint8Array, hash: RsaSignatureHash = 'sha256',
): Uint8Array {
  const k = byteLength(key.n);
  const em = emsaPkcs1V15(message, k, hash);
  return bigToBe(modPow(beToBig(em), key.d, key.n), k);
}

/**
 * `RSASSA-PKCS1-V1_5-VERIFY` (§8.2.2) : on ré-encode et on compare, plutôt
 * que de décortiquer le bourrage reçu. C'est la forme que la RFC
 * recommande, et celle qui ferme la porte aux signatures forgées à la
 * Bleichenbacher sur un bourrage trop permissif.
 */
export function rsaVerify(
  key: RsaPublicKey, message: Uint8Array, signature: Uint8Array, hash: RsaSignatureHash = 'sha256',
): boolean {
  const k = byteLength(key.n);
  if (signature.length !== k) return false;
  const s = beToBig(signature);
  if (s >= key.n) return false;
  let attendu: Uint8Array;
  try {
    attendu = emsaPkcs1V15(message, k, hash);
  } catch {
    return false;
  }
  const em = bigToBe(modPow(s, key.e, key.n), k);
  let diff = 0;
  for (let i = 0; i < k; i++) diff |= em[i] ^ attendu[i];
  return diff === 0;
}

/**
 * `RSAES-PKCS1-V1_5-ENCRYPT` (RFC 8017 §7.2.1) : `0x00 || 0x02 || PS || 0x00 || M`,
 * PS étant au moins huit octets non nuls tirés au hasard. C'est le chiffrement du
 * secret pré-maître de `TLS_RSA_*` (RFC 5246 §7.4.7.1).
 */
export function rsaEncryptPkcs1(
  key: RsaPublicKey, message: Uint8Array, random: RandomBytes = defaultRandom,
): Uint8Array {
  const k = byteLength(key.n);
  if (message.length > k - 11) throw new RangeError('RSA: message too long');
  const em = new Uint8Array(k);
  em[1] = 0x02;
  const padding = k - message.length - 3;
  const fresh = random(padding);
  for (let i = 0; i < padding; i++) {
    let value = fresh[i];
    while (value === 0) value = random(1)[0];
    em[2 + i] = value;
  }
  em.set(message, k - message.length);
  return bigToBe(modPow(beToBig(em), key.e, key.n), k);
}

/** `RSAES-PKCS1-V1_5-DECRYPT` (§7.2.2) ; `null` si le bourrage est invalide. */
export function rsaDecryptPkcs1(key: RsaPrivateKey, ciphertext: Uint8Array): Uint8Array | null {
  const k = byteLength(key.n);
  if (ciphertext.length !== k) return null;
  const c = beToBig(ciphertext);
  if (c >= key.n) return null;
  const em = bigToBe(modPow(c, key.d, key.n), k);
  if (em[0] !== 0x00 || em[1] !== 0x02) return null;
  let i = 2;
  while (i < k && em[i] !== 0x00) i++;
  if (i === k || i < 10) return null;
  return em.slice(i + 1);
}

/**
 * La sérialisation que `PkiPublicKey.material`/`PkiPrivateKey.material`
 * transportent. Elle n'est pas du DER — même convention que le reste de
 * `src/network/pki/` — mais elle porte les VRAIS entiers, si bien que
 * `openssl rsa -modulus` a maintenant un module à afficher.
 */
export function publicKeyToMaterial(k: RsaPublicKey): string {
  return `rsa-pub:${bytesToHex(bigToBe(k.n, byteLength(k.n)))}:${k.e.toString(16)}`;
}

export function privateKeyToMaterial(k: RsaPrivateKey): string {
  return `rsa-priv:${bytesToHex(bigToBe(k.n, byteLength(k.n)))}:${k.e.toString(16)}`
    + `:${bytesToHex(bigToBe(k.d, byteLength(k.n)))}`
    + (k.others === undefined ? '' : `:${[k.p!, k.q!, ...k.others].map((prime) => prime.toString(16)).join(',')}`);
}

export function materialToPublicKey(material: string): RsaPublicKey | null {
  const parts = material.split(':');
  if (parts[0] !== 'rsa-pub' && parts[0] !== 'rsa-priv') return null;
  if (parts.length < 3) return null;
  try {
    return { n: beToBig(hexToBytes(parts[1])), e: BigInt(`0x${parts[2]}`) };
  } catch { return null; }
}

export function materialToPrivateKey(material: string): RsaPrivateKey | null {
  const parts = material.split(':');
  if (parts[0] !== 'rsa-priv' || parts.length < 4) return null;
  try {
    const [p, q, ...others] = parts[4] === undefined ? [] : parts[4].split(',').map((prime) => BigInt(`0x${prime}`));
    return {
      n: beToBig(hexToBytes(parts[1])),
      e: BigInt(`0x${parts[2]}`),
      d: beToBig(hexToBytes(parts[3])),
      ...(others.length === 0 ? {} : { p, q, others }),
    };
  } catch { return null; }
}

/** La moitié publique d'une clé privée — ce que `rsa -pubout` extrait. */
export function publicPartOf(material: string): string {
  const pub = materialToPublicKey(material);
  return pub === null ? material : publicKeyToMaterial(pub);
}

/** Le module en hexadécimal majuscule, la forme qu'openssl affiche. */
export function modulusHex(material: string): string | null {
  const pub = materialToPublicKey(material);
  return pub === null ? null : bytesToHex(bigToBe(pub.n, byteLength(pub.n))).toUpperCase();
}
