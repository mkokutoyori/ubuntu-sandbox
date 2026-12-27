const LSA_CHECKSUM_OFFSET = 14;
const FLETCHER_MODULUS = 255;

export function fletcherChecksum(afterAge: readonly number[]): number {
  let c0 = 0;
  let c1 = 0;
  for (const byte of afterAge) {
    c0 = (c0 + byte) % FLETCHER_MODULUS;
    c1 = (c1 + c0) % FLETCHER_MODULUS;
  }
  const length = afterAge.length;
  const position = LSA_CHECKSUM_OFFSET + 1;
  let x = (((length - position) * c0 - c1) % FLETCHER_MODULUS + FLETCHER_MODULUS) % FLETCHER_MODULUS;
  let y = (((position - length - 1) * c0 + c1) % FLETCHER_MODULUS + FLETCHER_MODULUS) % FLETCHER_MODULUS;
  if (x === 0) x = FLETCHER_MODULUS;
  if (y === 0) y = FLETCHER_MODULUS;
  return (x << 8) | y;
}
