import { bytesToHex, hexToBytes } from '@/crypto/encoding';
import {
  ED25519_KEY_LEN, ED448_KEY_LEN, X25519_KEY_LEN, X448_KEY_LEN, ed25519PublicKey, ed25519Sign, ed25519Verify, ed448PublicKey, ed448Sign, ed448Verify, isAllZero,
  x25519, x25519Base, x448, x448Base,
} from '@/crypto/ecc';

export type EdwardsAlgorithm = 'ed25519' | 'ed448';
export type MontgomeryAlgorithm = 'x25519' | 'x448';
export type RawKeyAlgorithm = EdwardsAlgorithm | MontgomeryAlgorithm;

interface RawKeyKind {
  readonly length: number;
  readonly oid: string;
  readonly publicPoint: (secret: Uint8Array) => Uint8Array;
}

const KINDS: Readonly<Record<RawKeyAlgorithm, RawKeyKind>> = {
  x25519: { length: X25519_KEY_LEN, oid: '1.3.101.110', publicPoint: x25519Base },
  x448: { length: X448_KEY_LEN, oid: '1.3.101.111', publicPoint: x448Base },
  ed25519: { length: ED25519_KEY_LEN, oid: '1.3.101.112', publicPoint: ed25519PublicKey },
  ed448: { length: ED448_KEY_LEN, oid: '1.3.101.113', publicPoint: ed448PublicKey },
};
const SIGNERS = { ed25519: { sign: ed25519Sign, verify: ed25519Verify }, ed448: { sign: ed448Sign, verify: ed448Verify } } as const;
const EXCHANGES: Readonly<Record<MontgomeryAlgorithm, (secret: Uint8Array, point: Uint8Array) => Uint8Array>> = { x25519, x448 };

export interface RawKey {
  readonly algorithm: RawKeyAlgorithm;
  readonly secret: Uint8Array | null;
  readonly point: Uint8Array;
}

export const isRawKeyAlgorithm = (name: string): name is RawKeyAlgorithm => Object.prototype.hasOwnProperty.call(KINDS, name);

export const isEdwards = (name: string): name is EdwardsAlgorithm => name === 'ed25519' || name === 'ed448';

export const isMontgomery = (name: string): name is MontgomeryAlgorithm => name === 'x25519' || name === 'x448';

export const rawKeyLength = (algorithm: RawKeyAlgorithm): number => KINDS[algorithm].length;

export const rawKeyOid = (algorithm: RawKeyAlgorithm): string => KINDS[algorithm].oid;

export const rawAlgorithmOfOid = (oid: string): RawKeyAlgorithm | undefined => (Object.keys(KINDS) as RawKeyAlgorithm[]).find((name) => KINDS[name].oid === oid);

export const rawPrivateToMaterial = (algorithm: RawKeyAlgorithm, secret: Uint8Array): string =>
  `${algorithm}-priv:${bytesToHex(secret)}:${bytesToHex(KINDS[algorithm].publicPoint(secret))}`;

export const rawPublicToMaterial = (algorithm: RawKeyAlgorithm, point: Uint8Array): string => `${algorithm}-pub:${bytesToHex(point)}`;

export function rawKeyOf(material: string): RawKey | null {
  const [label, first, second] = material.split(':');
  const [, algorithm, part] = /^(\w+)-(priv|pub)$/.exec(label) ?? [];
  if (algorithm === undefined || !isRawKeyAlgorithm(algorithm)) return null;
  if (part === 'pub') return { algorithm, secret: null, point: hexToBytes(first) };
  return second === undefined ? null : { algorithm, secret: hexToBytes(first), point: hexToBytes(second) };
}

export function edwardsSign({ algorithm, secret }: RawKey, message: Uint8Array): string | null {
  return isEdwards(algorithm) && secret !== null ? `${algorithm}:${bytesToHex(SIGNERS[algorithm].sign(secret, message))}` : null;
}

export function edwardsVerify({ algorithm, point }: RawKey, message: Uint8Array, signature: string): boolean {
  if (!isEdwards(algorithm) || !signature.startsWith(`${algorithm}:`)) return false;
  return SIGNERS[algorithm].verify(point, message, hexToBytes(signature.slice(algorithm.length + 1)));
}

export function montgomeryShared(own: RawKey, peer: RawKey | null): Uint8Array | null {
  if (!isMontgomery(own.algorithm) || own.secret === null || peer?.algorithm !== own.algorithm) return null;
  const shared = EXCHANGES[own.algorithm](own.secret, peer.point);
  return isAllZero(shared) ? null : shared;
}
