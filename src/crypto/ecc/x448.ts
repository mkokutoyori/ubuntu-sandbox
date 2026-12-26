import { bigIntToLittleEndian, littleEndianToBigInt } from './curve25519Field';
import { montgomeryLadder, type MontgomeryCurve } from './montgomeryLadder';

const P448 = (1n << 448n) - (1n << 224n) - 1n;

export const X448_KEY_LEN = 56;

const mod = (value: bigint): bigint => {
  const rest = value % P448;
  return rest < 0n ? rest + P448 : rest;
};

function invert(value: bigint): bigint {
  let [result, base, exponent] = [1n, mod(value), P448 - 2n];
  for (; exponent > 0n; exponent >>= 1n) {
    if (exponent & 1n) result = mod(result * base);
    base = mod(base * base);
  }
  return result;
}

const CURVE448: MontgomeryCurve = { bits: 448, a24: 39081n, mod, invert };

function clamped(scalar: Uint8Array): Uint8Array {
  const bytes = Uint8Array.from(scalar);
  bytes[0] &= 252;
  bytes[X448_KEY_LEN - 1] |= 128;
  return bytes;
}

export function x448(scalar: Uint8Array, uCoordinate: Uint8Array): Uint8Array {
  return bigIntToLittleEndian(montgomeryLadder(CURVE448, littleEndianToBigInt(clamped(scalar)), littleEndianToBigInt(uCoordinate)), X448_KEY_LEN);
}

export const x448Base = (scalar: Uint8Array): Uint8Array => x448(scalar, Uint8Array.of(5, ...new Uint8Array(X448_KEY_LEN - 1)));
