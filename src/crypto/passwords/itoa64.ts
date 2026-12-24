export const ITOA64 = './0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

export function atoi64(character: string | undefined): number {
  return character === undefined || character === '' ? -1 : ITOA64.indexOf(character);
}

export function encode64(bytes: Uint8Array): string {
  let out = '';
  for (let at = 0; at < bytes.length; at += 3) {
    let value = 0;
    let bits = 0;
    for (const byte of bytes.subarray(at, at + 3)) {
      value |= byte << bits;
      bits += 8;
    }
    for (let taken = 0; taken < bits; taken += 6) out += ITOA64[(value >>> taken) & 0x3f];
  }
  return out;
}

export function decode64(text: string): Uint8Array | null {
  const out: number[] = [];
  for (let at = 0; at < text.length; at += 4) {
    const group = [...text.slice(at, at + 4)].map(atoi64);
    if (group.includes(-1) || group.length === 1) return null;
    const value = group.reduce((sum, digit, index) => sum | (digit << (6 * index)), 0);
    const count = group.length - 1;
    if (count < 3 && value >>> (8 * count) !== 0) return null;
    for (let index = 0; index < count; index++) out.push((value >>> (8 * index)) & 0xff);
  }
  return Uint8Array.from(out);
}
