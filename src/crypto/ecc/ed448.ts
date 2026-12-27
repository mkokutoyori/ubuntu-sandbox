import { concatBytes, utf8ToBytes } from '@/crypto/encoding';
import { shake } from '../hash/sha3';
import { bigIntToLittleEndian, littleEndianToBigInt } from './curve25519Field';
import { invert448, mod448, P448, pow448 } from './curve448Field';

export const ED448_KEY_LEN = 57;
export const ED448_SIGNATURE_LEN = 114;

const ORDER = (1n << 446n) - 13818066809895115352007386748515426880336692474882178609894547503885n;
const D = P448 - 39081n;
const COFACTOR = 4n;
const DOMAIN = concatBytes([utf8ToBytes('SigEd448'), Uint8Array.of(0, 0)]);

interface ProjectivePoint { readonly x: bigint; readonly y: bigint; readonly z: bigint }

const IDENTITY: ProjectivePoint = { x: 0n, y: 1n, z: 1n };
const BASE: ProjectivePoint = {
  x: 224580040295924300187604334099896036246789641632564134246125461686950415467406032909029192869357953282578032075146446173674602635247710n,
  y: 298819210078481492676017930443930673437544040154080242095928241372331506189835876003536878655418784733982303233503462500531545062832660n,
  z: 1n,
};

function add(p: ProjectivePoint, q: ProjectivePoint): ProjectivePoint {
  const a = mod448(p.z * q.z);
  const b = mod448(a * a);
  const c = mod448(p.x * q.x);
  const d = mod448(p.y * q.y);
  const e = mod448(D * mod448(c * d));
  const f = mod448(b - e);
  const g = mod448(b + e);
  const h = mod448((p.x + p.y) * (q.x + q.y));
  return { x: mod448(mod448(a * f) * (h - c - d)), y: mod448(mod448(a * g) * (d - c)), z: mod448(f * g) };
}

function double(p: ProjectivePoint): ProjectivePoint {
  const b = mod448((p.x + p.y) * (p.x + p.y));
  const c = mod448(p.x * p.x);
  const d = mod448(p.y * p.y);
  const e = mod448(c + d);
  const j = mod448(e - 2n * mod448(p.z * p.z));
  return { x: mod448((b - e) * j), y: mod448(e * (c - d)), z: mod448(e * j) };
}

function multiply(scalar: bigint, point: ProjectivePoint): ProjectivePoint {
  let result = IDENTITY;
  for (let bit = BigInt(scalar.toString(2).length - 1); bit >= 0n; bit--) {
    result = double(result);
    if ((scalar >> bit) & 1n) result = add(result, point);
  }
  return result;
}

const samePoint = (p: ProjectivePoint, q: ProjectivePoint): boolean =>
  mod448(p.x * q.z - q.x * p.z) === 0n && mod448(p.y * q.z - q.y * p.z) === 0n;

function encode({ x, y, z }: ProjectivePoint): Uint8Array {
  const inverse = invert448(z);
  const bytes = bigIntToLittleEndian(mod448(y * inverse), ED448_KEY_LEN);
  bytes[ED448_KEY_LEN - 1] |= Number(mod448(x * inverse) & 1n) << 7;
  return bytes;
}

function decode(bytes: Uint8Array): ProjectivePoint | null {
  if (bytes.length !== ED448_KEY_LEN) return null;
  const last = bytes[ED448_KEY_LEN - 1];
  if ((last & 0x7f) !== 0) return null;
  const y = littleEndianToBigInt(bytes.subarray(0, ED448_KEY_LEN - 1));
  if (y >= P448) return null;
  const u = mod448(y * y - 1n);
  const v = mod448(D * mod448(y * y) - 1n);
  const u3v = mod448(mod448(mod448(u * u) * u) * v);
  const root = mod448(u3v * pow448(mod448(mod448(u3v * mod448(u * u)) * mod448(v * v)), (P448 - 3n) / 4n));
  if (mod448(v * mod448(root * root)) !== u) return null;
  const sign = BigInt(last >> 7);
  if (root === 0n && sign === 1n) return null;
  return { x: (root & 1n) === sign ? root : P448 - root, y, z: 1n };
}

const reducedHash = (...parts: readonly Uint8Array[]): bigint => littleEndianToBigInt(shake(256, concatBytes([DOMAIN, ...parts]), ED448_SIGNATURE_LEN)) % ORDER;

function expandSeed(seed: Uint8Array): { readonly scalar: bigint; readonly prefix: Uint8Array } {
  const digest = shake(256, seed, ED448_SIGNATURE_LEN);
  const low = Uint8Array.from(digest.subarray(0, ED448_KEY_LEN));
  low[0] &= 0xfc;
  low[ED448_KEY_LEN - 2] |= 0x80;
  low[ED448_KEY_LEN - 1] = 0;
  return { scalar: littleEndianToBigInt(low), prefix: digest.subarray(ED448_KEY_LEN) };
}

export const ed448PublicKey = (seed: Uint8Array): Uint8Array => encode(multiply(expandSeed(seed).scalar, BASE));

export function ed448Sign(seed: Uint8Array, message: Uint8Array): Uint8Array {
  const { scalar, prefix } = expandSeed(seed);
  const publicKey = encode(multiply(scalar, BASE));
  const nonce = reducedHash(prefix, message);
  const commitment = encode(multiply(nonce, BASE));
  const challenge = reducedHash(commitment, publicKey, message);
  return concatBytes([commitment, bigIntToLittleEndian((nonce + challenge * scalar) % ORDER, ED448_KEY_LEN)]);
}

export function ed448Verify(publicKey: Uint8Array, message: Uint8Array, signature: Uint8Array): boolean {
  if (signature.length !== ED448_SIGNATURE_LEN) return false;
  const commitment = signature.subarray(0, ED448_KEY_LEN);
  const [a, r] = [decode(publicKey), decode(commitment)];
  const s = littleEndianToBigInt(signature.subarray(ED448_KEY_LEN));
  if (a === null || r === null || s >= ORDER) return false;
  const challenge = reducedHash(commitment, publicKey, message);
  return samePoint(multiply(COFACTOR * s, BASE), multiply(COFACTOR, add(r, multiply(challenge, a))));
}
