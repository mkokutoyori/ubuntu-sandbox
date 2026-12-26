export const P448 = (1n << 448n) - (1n << 224n) - 1n;

export const mod448 = (value: bigint): bigint => {
  const rest = value % P448;
  return rest < 0n ? rest + P448 : rest;
};

export function pow448(value: bigint, power: bigint): bigint {
  let [result, base] = [1n, mod448(value)];
  for (let exponent = power; exponent > 0n; exponent >>= 1n) {
    if (exponent & 1n) result = mod448(result * base);
    base = mod448(base * base);
  }
  return result;
}

export const invert448 = (value: bigint): bigint => pow448(value, P448 - 2n);
