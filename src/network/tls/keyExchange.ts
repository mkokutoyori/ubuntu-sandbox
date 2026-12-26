import { bytesToHex, hexToBytes } from '@/crypto/encoding';
import { bigToBytes, isAllZero, P256, P384, P521, x25519, x25519Base, X25519_KEY_LEN, x448, x448Base, X448_KEY_LEN, type NistCurve } from '@/crypto/ecc';
import { ecPublicToMaterial, materialToEcPublic } from '@/crypto/ecc/curveMaterial';
import { generateModpKeyPair, groupNamed, modpFromHex, modpSharedSecret, type ModpGroup } from '@/crypto/dh/modp';
import { bytesToBig } from '@/crypto/ecc/nistCurve';

export const X25519_GROUP = 'x25519';
export const P256_GROUP = 'secp256r1';
export const X448_GROUP = 'x448';

export const OPENSSL_DEFAULT_GROUPS: readonly string[] = [
  X25519_GROUP, P256_GROUP, X448_GROUP, 'secp521r1', 'secp384r1', 'ffdhe2048', 'ffdhe3072', 'ffdhe4096', 'ffdhe6144', 'ffdhe8192',
];

export const IMPLEMENTED_GROUPS: readonly string[] = OPENSSL_DEFAULT_GROUPS;

export function isImplementedGroup(group: string): boolean {
  return IMPLEMENTED_GROUPS.includes(group);
}

export const isEllipticGroup = (group: string): boolean => isImplementedGroup(group) && !group.startsWith('ffdhe');

const CURVE_TEXTS: Readonly<Record<string, string>> = { secp256r1: 'prime256v1, 256', secp384r1: 'secp384r1, 384', secp521r1: 'secp521r1, 521' };

export function temporaryKeyText(group: string): string {
  if (group === X25519_GROUP) return 'X25519, 253 bits';
  if (group === X448_GROUP) return 'X448, 448 bits';
  if (group.startsWith('ffdhe')) return `DH, ${group.slice('ffdhe'.length)} bits`;
  return `ECDH, ${CURVE_TEXTS[group] ?? `${group}, 0`} bits`;
}

export interface KeyExchangeKeyPair {
  readonly group: string;
  readonly privateKey: Uint8Array;
  readonly share: string;
}

interface AgreedKeys {
  readonly privateKey: Uint8Array;
  readonly publicHex: string;
}

interface AgreementGroup {
  generate(): AgreedKeys;
  agree(privateKey: Uint8Array, peerHex: string): Uint8Array | null;
}

function randomBytes(length: number): Uint8Array {
  return Uint8Array.from({ length }, () => Math.floor(Math.random() * 256));
}

function montgomeryGroup(length: number, base: (scalar: Uint8Array) => Uint8Array, multiply: (scalar: Uint8Array, u: Uint8Array) => Uint8Array): AgreementGroup {
  return {
    generate: () => {
      const privateKey = randomBytes(length);
      return { privateKey, publicHex: bytesToHex(base(privateKey)) };
    },
    agree: (privateKey, peerHex) => {
      if (peerHex.length !== length * 2) return null;
      const shared = multiply(privateKey, hexToBytes(peerHex));
      return isAllZero(shared) ? null : shared;
    },
  };
}

function curveGroup(curve: NistCurve): AgreementGroup {
  return {
    generate: () => {
      const scalar = curve.generatePrivateScalar(randomBytes);
      return { privateKey: bigToBytes(scalar, curve.fieldBytes), publicHex: ecPublicToMaterial(curve, curve.publicKey(scalar)).slice('ec-pub:'.length) };
    },
    agree: (privateKey, peerHex) => {
      const peer = materialToEcPublic(`ec-pub:${peerHex}`);
      return peer === null || peer.curve !== curve ? null : curve.ecdh(bytesToBig(privateKey), peer.point);
    },
  };
}

function finiteFieldGroup(group: ModpGroup): AgreementGroup {
  const length = group.bits / 8;
  return {
    generate: () => {
      const { privateKey, publicKey } = generateModpKeyPair(group);
      return { privateKey: bigToBytes(privateKey, length), publicHex: bytesToHex(bigToBytes(publicKey, length)) };
    },
    agree: (privateKey, peerHex) => {
      if (peerHex.length !== length * 2) return null;
      const shared = modpSharedSecret({ group, privateKey: bytesToBig(privateKey), publicKey: 0n }, modpFromHex(peerHex));
      return shared === null ? null : bigToBytes(shared, length);
    },
  };
}

const GROUPS: Readonly<Record<string, AgreementGroup>> = {
  [X25519_GROUP]: montgomeryGroup(X25519_KEY_LEN, x25519Base, x25519), [X448_GROUP]: montgomeryGroup(X448_KEY_LEN, x448Base, x448),
  [P256_GROUP]: curveGroup(P256), secp384r1: curveGroup(P384), secp521r1: curveGroup(P521),
  ...Object.fromEntries(OPENSSL_DEFAULT_GROUPS.filter((name) => name.startsWith('ffdhe')).map((name) => [name, finiteFieldGroup(groupNamed(name)!)])),
};

export function generateKeyExchange(group: string): KeyExchangeKeyPair {
  const keys = GROUPS[group]?.generate();
  return keys === undefined ? { group, privateKey: new Uint8Array(0), share: `${group}:` } : { group, privateKey: keys.privateKey, share: `${group}:${keys.publicHex}` };
}

export function parseShare(share: string): { group: string; body: string } | null {
  const separator = share.indexOf(':');
  return separator === -1 ? null : { group: share.slice(0, separator), body: share.slice(separator + 1) };
}

export function sharedSecret(own: KeyExchangeKeyPair, peerShare: string): string | null {
  const peer = parseShare(peerShare);
  if (peer === null || peer.group !== own.group || !/^[0-9a-f]+$/i.test(peer.body)) return null;
  const shared = GROUPS[own.group]?.agree(own.privateKey, peer.body) ?? null;
  return shared === null ? null : bytesToHex(shared);
}
