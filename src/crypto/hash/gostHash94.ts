import { loadLittleEndianWords, storeLittleEndianWords } from './littleEndianWords';

const BLOCK_SIZE = 32;

const TEST_PARAMETER_BOXES = [
  '4a92d80e6b1c7f53', 'eb4c6dfa23810759', '581da342efc7609b', '7da1089fe46cb253',
  '6c715fd84a9e03b2', '4ba0721d36859cfe', 'db413f590ae7682c', '1fd057a4923e6b8c',
];

const CIPHER_TABLE = new Int32Array(4 * 256);
for (let table = 0; table < 4; table++) {
  for (let byte = 0; byte < 256; byte++) {
    const low = parseInt(TEST_PARAMETER_BOXES[table * 2][byte & 15], 16);
    const high = parseInt(TEST_PARAMETER_BOXES[table * 2 + 1][byte >> 4], 16);
    const value = ((high << 4) | low) << (table * 8);
    CIPHER_TABLE[table * 256 + byte] = (value << 11) | (value >>> 21);
  }
}

const THIRD_KEY_CONSTANT = [0xff00ff00, 0xff00ff00, 0x00ff00ff, 0x00ff00ff, 0x00ffff00, 0xff0000ff, 0x000000ff, 0xff00ffff];

function substitute(value: number): number {
  return CIPHER_TABLE[value & 0xff] ^ CIPHER_TABLE[256 + ((value >>> 8) & 0xff)]
    ^ CIPHER_TABLE[512 + ((value >>> 16) & 0xff)] ^ CIPHER_TABLE[768 + (value >>> 24)];
}

function encrypt(key: Int32Array, low: number, high: number): [number, number] {
  let right = low;
  let left = high;
  for (let round = 0; round < 32; round++) {
    const next = left ^ substitute((right + key[round < 24 ? round & 7 : 31 - round]) | 0);
    left = right;
    right = next;
  }
  return [left, right];
}

function transformA(words: Int32Array): Int32Array {
  return Int32Array.of(words[2], words[3], words[4], words[5], words[6], words[7], words[0] ^ words[2], words[1] ^ words[3]);
}

function transformP(words: Int32Array): Int32Array {
  const bytes = new Uint8Array(words.buffer);
  const out = new Uint8Array(32);
  for (let i = 0; i < 4; i++) for (let k = 0; k < 8; k++) out[i + 4 * k] = bytes[8 * i + k];
  return new Int32Array(out.buffer);
}

function shiftRegister(cells: Uint16Array, rounds: number): void {
  for (let round = 0; round < rounds; round++) {
    const feedback = cells[0] ^ cells[1] ^ cells[2] ^ cells[3] ^ cells[12] ^ cells[15];
    cells.copyWithin(0, 1);
    cells[15] = feedback;
  }
}

function compress(hash: Int32Array, message: Int32Array): void {
  let u = Int32Array.from(hash);
  let v = Int32Array.from(message);
  const mixed = new Int32Array(8);
  for (let part = 0; part < 4; part++) {
    if (part > 0) {
      u = transformA(u);
      if (part === 2) for (let word = 0; word < 8; word++) u[word] ^= THIRD_KEY_CONSTANT[word];
      v = transformA(transformA(v));
    }
    const key = transformP(u.map((word, index) => word ^ v[index]));
    const [low, high] = encrypt(key, hash[part * 2], hash[part * 2 + 1]);
    mixed[part * 2] = low;
    mixed[part * 2 + 1] = high;
  }
  const cells = new Uint16Array(mixed.buffer);
  shiftRegister(cells, 12);
  for (let word = 0; word < 8; word++) mixed[word] ^= message[word];
  shiftRegister(cells, 1);
  for (let word = 0; word < 8; word++) mixed[word] ^= hash[word];
  shiftRegister(cells, 61);
  hash.set(mixed);
}

function accumulate(sum: Int32Array, message: Int32Array): void {
  let carry = 0;
  for (let word = 0; word < 8; word++) {
    const total = (sum[word] >>> 0) + (message[word] >>> 0) + carry;
    sum[word] = total;
    carry = total > 0xffffffff ? 1 : 0;
  }
}

export function gostHash94(input: Uint8Array): Uint8Array {
  const hash = new Int32Array(8);
  const sum = new Int32Array(8);
  const block = new Int32Array(8);
  const padded = new Uint8Array(Math.ceil(input.length / BLOCK_SIZE) * BLOCK_SIZE);
  padded.set(input);
  for (let offset = 0; offset < padded.length; offset += BLOCK_SIZE) {
    loadLittleEndianWords(block, padded, offset);
    accumulate(sum, block);
    compress(hash, block);
  }
  compress(hash, Int32Array.of(input.length << 3, Math.floor(input.length / 0x20000000), 0, 0, 0, 0, 0, 0));
  compress(hash, sum);
  return storeLittleEndianWords(hash);
}
