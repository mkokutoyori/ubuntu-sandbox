import { bigIntToLittleEndian, littleEndianToBigInt } from './curve25519Field';
import { invert448, mod448 } from './curve448Field';
import { montgomeryLadder, type MontgomeryCurve } from './montgomeryLadder';

export const X448_KEY_LEN = 56;

const CURVE448: MontgomeryCurve = { bits: 448, a24: 39081n, mod: mod448, invert: invert448 };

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
