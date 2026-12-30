export interface MontgomeryCurve {
  readonly bits: number;
  readonly a24: bigint;
  readonly mod: (value: bigint) => bigint;
  readonly invert: (value: bigint) => bigint;
}

export function montgomeryLadder({ bits, a24, mod, invert }: MontgomeryCurve, scalar: bigint, uCoordinate: bigint): bigint {
  const x1 = mod(uCoordinate);
  let [x2, z2, x3, z3, swap] = [1n, 0n, x1, 1n, 0n];
  for (let t = bits - 1; t >= 0; t--) {
    const bit = (scalar >> BigInt(t)) & 1n;
    swap ^= bit;
    if (swap) [x2, x3, z2, z3] = [x3, x2, z3, z2];
    swap = bit;
    const a = mod(x2 + z2);
    const aa = mod(a * a);
    const b = mod(x2 - z2);
    const bb = mod(b * b);
    const e = mod(aa - bb);
    const da = mod(mod(x3 - z3) * a);
    const cb = mod(mod(x3 + z3) * b);
    x3 = mod((da + cb) * (da + cb));
    z3 = mod(x1 * mod((da - cb) * (da - cb)));
    x2 = mod(aa * bb);
    z2 = mod(e * mod(aa + a24 * e));
  }
  if (swap) [x2, z2] = [x3, z3];
  return mod(x2 * invert(z2));
}
