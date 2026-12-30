import { bitLength, defaultRandom, modPow, type RandomBytes } from '../numbers/primes';
import { beToBig, modInverse } from '../rsa/rsa';
import type { DsaDomain } from './domain';

export interface DsaPublicKey extends DsaDomain { readonly y: bigint }
export interface DsaPrivateKey extends DsaPublicKey { readonly x: bigint }
export interface DsaSignature { readonly r: bigint; readonly s: bigint }

const SUBPRIME_BITS: readonly number[] = [160, 224, 256];
const EXTRA_RANDOM_BYTES = 8;
const PRIVATE_LABEL = 'dsa-priv';
const PUBLIC_LABEL = 'dsa-pub';

const residueBelow = (bound: bigint, random: RandomBytes): bigint =>
  1n + (beToBig(random(Math.ceil(bitLength(bound) / 8) + EXTRA_RANDOM_BYTES)) % (bound - 1n));

export function dsaPrivateKeyOf({ p, q, g }: DsaDomain, x: bigint): DsaPrivateKey {
  return { p, q, g, x, y: modPow(g, x, p) };
}

export function generateDsaKey(domain: DsaDomain, random: RandomBytes = defaultRandom): DsaPrivateKey {
  return dsaPrivateKeyOf(domain, residueBelow(domain.q, random));
}

function representative(digest: Uint8Array, q: bigint): bigint {
  return beToBig(digest.slice(0, Math.ceil(bitLength(q) / 8)));
}

export function dsaSign({ p, q, g, x }: DsaPrivateKey, digest: Uint8Array, random: RandomBytes = defaultRandom): DsaSignature {
  const m = representative(digest, q);
  for (;;) {
    const k = residueBelow(q, random);
    const r = modPow(g, k, p) % q;
    const s = (modInverse(k, q) * (m + r * x)) % q;
    if (r !== 0n && s !== 0n) return { r, s };
  }
}

export function dsaVerify({ p, q, g, y }: DsaPublicKey, digest: Uint8Array, { r, s }: DsaSignature): boolean {
  if (!SUBPRIME_BITS.includes(bitLength(q)) || r <= 0n || r >= q || s <= 0n || s >= q) return false;
  const w = modInverse(s, q);
  const u1 = (representative(digest, q) * w) % q;
  const u2 = (r * w) % q;
  return ((modPow(g, u1, p) * modPow(y, u2, p)) % p) % q === r;
}

const fieldsText = (label: string, values: readonly bigint[]): string => [label, ...values.map((value) => value.toString(16))].join(':');

export const dsaPublicToMaterial = ({ p, q, g, y }: DsaPublicKey): string => fieldsText(PUBLIC_LABEL, [p, q, g, y]);
export const dsaPrivateToMaterial = ({ p, q, g, y, x }: DsaPrivateKey): string => fieldsText(PRIVATE_LABEL, [p, q, g, y, x]);

export function materialToDsaPublic(material: string): DsaPublicKey | null {
  const [label, ...fields] = material.split(':');
  if ((label !== PUBLIC_LABEL && label !== PRIVATE_LABEL) || fields.length < 4) return null;
  const [p, q, g, y] = fields.map((field) => BigInt(`0x${field}`));
  return { p, q, g, y };
}

export function materialToDsaPrivate(material: string): DsaPrivateKey | null {
  const [label, ...fields] = material.split(':');
  if (label !== PRIVATE_LABEL || fields.length !== 5) return null;
  const [p, q, g, y, x] = fields.map((field) => BigInt(`0x${field}`));
  return { p, q, g, y, x };
}
