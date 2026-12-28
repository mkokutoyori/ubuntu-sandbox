import { bitLength, defaultRandom, modPow, type RandomBytes } from '../numbers/primes';
import { beToBig } from '../rsa/rsa';
import { namedGroupOf } from './modp';

export interface DhParameters {
  readonly prime: bigint;
  readonly generator: bigint;
  readonly subprime?: bigint;
}

export interface DhPublicKey extends DhParameters { readonly y: bigint }
export interface DhPrivateKey extends DhPublicKey { readonly x: bigint }

const PRIVATE_LABEL = 'dh-priv';
const PUBLIC_LABEL = 'dh-pub';
const EXTRA_RANDOM_BYTES = 8;

const below = (bound: bigint, random: RandomBytes): bigint => beToBig(random(Math.ceil(bitLength(bound) / 8) + EXTRA_RANDOM_BYTES)) % bound;

function privateValue({ prime, generator, subprime }: DhParameters, random: RandomBytes): bigint {
  const order = subprime ?? (namedGroupOf(prime, generator) === undefined ? null : (prime - 1n) / 2n);
  if (order !== null) return 1n + below(order - 1n, random);
  const top = 1n << BigInt(bitLength(prime) - 2);
  const chosen = top + below(top, random);
  return generator === 2n && prime % 8n === 3n ? chosen & ~1n : chosen;
}

export function dhPrivateKeyOf(parameters: DhParameters, x: bigint): DhPrivateKey {
  return { ...parameters, x, y: modPow(parameters.generator, x, parameters.prime) };
}

export function generateDhKey(parameters: DhParameters, random: RandomBytes = defaultRandom): DhPrivateKey {
  return dhPrivateKeyOf(parameters, privateValue(parameters, random));
}

export function dhSharedSecret({ x, prime, generator }: DhPrivateKey, peer: DhPublicKey): bigint | null {
  if (peer.prime !== prime || peer.generator !== generator || peer.y <= 1n || peer.y >= prime - 1n) return null;
  return modPow(peer.y, x, prime);
}

const fieldsText = (label: string, { prime, generator, subprime }: DhParameters, values: readonly bigint[]): string =>
  [label, ...[prime, generator, subprime ?? null, ...values].map((value) => (value === null ? '-' : value.toString(16)))].join(':');

export const dhPublicToMaterial = (key: DhPublicKey): string => fieldsText(PUBLIC_LABEL, key, [key.y]);
export const dhPrivateToMaterial = (key: DhPrivateKey): string => fieldsText(PRIVATE_LABEL, key, [key.y, key.x]);

function fieldsOf(material: string, labels: readonly string[], count: number): readonly (bigint | null)[] | null {
  const [label, ...fields] = material.split(':');
  return labels.includes(label) && fields.length >= count ? fields.map((field) => (field === '-' ? null : BigInt(`0x${field}`))) : null;
}

export function materialToDhPublic(material: string): DhPublicKey | null {
  const fields = fieldsOf(material, [PUBLIC_LABEL, PRIVATE_LABEL], 4);
  if (fields === null) return null;
  const [prime, generator, subprime, y] = fields;
  return { prime: prime!, generator: generator!, ...(subprime === null ? {} : { subprime }), y: y! };
}

export function materialToDhPrivate(material: string): DhPrivateKey | null {
  const fields = fieldsOf(material, [PRIVATE_LABEL], 5);
  const publicKey = materialToDhPublic(material);
  return fields === null || publicKey === null ? null : { ...publicKey, x: fields[4]! };
}
