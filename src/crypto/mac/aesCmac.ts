import { createAesEncryptor, AES_BLOCK_SIZE } from '../cipher/aes';

const REDUCTIONS: Readonly<Record<number, number>> = { 8: 0x1b, 16: 0x87 };

export function doubleBlock(block: Uint8Array): Uint8Array {
  const out = block.map((byte, i) => ((byte << 1) & 0xff) | (i + 1 < block.length ? block[i + 1] >> 7 : 0));
  if (block[0] & 0x80) out[block.length - 1] ^= REDUCTIONS[block.length];
  return out;
}

export function blockCipherCmac(encrypt: (block: Uint8Array) => Uint8Array, size: number, message: Uint8Array): Uint8Array {
  const k1 = doubleBlock(encrypt(new Uint8Array(size)));
  const blocks = Math.max(1, Math.ceil(message.length / size));
  const tail = message.subarray((blocks - 1) * size);
  const last = new Uint8Array(size);
  last.set(tail);
  if (tail.length < size) last[tail.length] = 0x80;
  const mask = tail.length === size ? k1 : doubleBlock(k1);
  let state = new Uint8Array(size);
  for (let b = 0; b < blocks - 1; b++) state = Uint8Array.from(encrypt(state.map((byte, i) => byte ^ message[b * size + i])));
  return encrypt(state.map((byte, i) => byte ^ last[i] ^ mask[i]));
}

export function aesCmac(key: Uint8Array, message: Uint8Array): Uint8Array {
  return blockCipherCmac(createAesEncryptor(key), AES_BLOCK_SIZE, message);
}
