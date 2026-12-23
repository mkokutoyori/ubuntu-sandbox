import { loadLittleEndianWords, padWithBitLength } from './littleEndianWords';

const BLOCK_SIZE = 64;
const GENERATOR_TEXT = 'Tiger - A Fast New Hash Function, by Ross Anderson and Eli Biham';
const GENERATOR_PASSES = 5;
const INITIAL = [0x89abcdef, 0x01234567, 0x76543210, 0xfedcba98, 0xc3b2e187, 0xf096a5b4];

const LOW = new Int32Array(1024);
const HIGH = new Int32Array(1024);

const state = new Int32Array(6);
const schedule = new Int32Array(16);

function subtractFrom(words: Int32Array, target: number, low: number, high: number): void {
  const borrow = (words[target] >>> 0) < (low >>> 0) ? 1 : 0;
  words[target] -= low;
  words[target + 1] -= high + borrow;
}

function addTo(words: Int32Array, target: number, low: number, high: number): void {
  const sum = (words[target] >>> 0) + (low >>> 0);
  words[target] = sum;
  words[target + 1] += high + (sum > 0xffffffff ? 1 : 0);
}

function applyRound(a: number, b: number, c: number, word: number, multiplier: number): void {
  const low = (state[c] ^= schedule[word]);
  const high = (state[c + 1] ^= schedule[word + 1]);
  const t1 = low & 0xff;
  const t2 = 256 + ((low >>> 16) & 0xff);
  const t3 = 512 + (high & 0xff);
  const t4 = 768 + ((high >>> 16) & 0xff);
  subtractFrom(state, a, LOW[t1] ^ LOW[t2] ^ LOW[t3] ^ LOW[t4], HIGH[t1] ^ HIGH[t2] ^ HIGH[t3] ^ HIGH[t4]);
  const u4 = 768 + ((low >>> 8) & 0xff);
  const u3 = 512 + (low >>> 24);
  const u2 = 256 + ((high >>> 8) & 0xff);
  const u1 = high >>> 24;
  addTo(state, b, LOW[u4] ^ LOW[u3] ^ LOW[u2] ^ LOW[u1], HIGH[u4] ^ HIGH[u3] ^ HIGH[u2] ^ HIGH[u1]);
  const product = (state[b] >>> 0) * multiplier;
  state[b] = product;
  state[b + 1] = Math.imul(state[b + 1], multiplier) + Math.floor(product / 0x100000000);
}

function xorInto(target: number, source: number): void {
  schedule[target] ^= schedule[source];
  schedule[target + 1] ^= schedule[source + 1];
}

function subtractMixed(target: number, source: number, shift: number): void {
  const low = ~schedule[source];
  const high = ~schedule[source + 1];
  if (shift > 0) subtractFrom(schedule, target, schedule[target - 2] ^ (low << shift), schedule[target - 1] ^ ((high << shift) | (low >>> (32 - shift))));
  else subtractFrom(schedule, target, schedule[target - 2] ^ ((low >>> -shift) | (high << (32 + shift))), schedule[target - 1] ^ (high >>> -shift));
}

function scheduleKey(): void {
  subtractFrom(schedule, 0, schedule[14] ^ 0xa5a5a5a5, schedule[15] ^ 0xa5a5a5a5);
  xorInto(2, 0);
  addTo(schedule, 4, schedule[2], schedule[3]);
  subtractMixed(6, 2, 19);
  xorInto(8, 6);
  addTo(schedule, 10, schedule[8], schedule[9]);
  subtractMixed(12, 8, -23);
  xorInto(14, 12);
  addTo(schedule, 0, schedule[14], schedule[15]);
  const low = ~schedule[14];
  const high = ~schedule[15];
  subtractFrom(schedule, 2, schedule[0] ^ (low << 19), schedule[1] ^ ((high << 19) | (low >>> 13)));
  xorInto(4, 2);
  addTo(schedule, 6, schedule[4], schedule[5]);
  subtractMixed(8, 4, -23);
  xorInto(10, 8);
  addTo(schedule, 12, schedule[10], schedule[11]);
  subtractFrom(schedule, 14, schedule[12] ^ 0x89abcdef, schedule[13] ^ 0x01234567);
}

function compress(): void {
  const [a0, a1, b0, b1, c0, c1] = state;
  const order = [0, 2, 4];
  [5, 7, 9].forEach((multiplier, pass) => {
    if (pass > 0) scheduleKey();
    for (let word = 0; word < 8; word++) {
      applyRound(order[word % 3], order[(word + 1) % 3], order[(word + 2) % 3], word * 2, multiplier);
    }
    order.unshift(order.pop() as number);
  });
  const out = [order[0], order[1], order[2]].flatMap((at) => [state[at], state[at + 1]]);
  state.set(out);
  state[0] ^= a0;
  state[1] ^= a1;
  subtractFrom(state, 2, b0, b1);
  addTo(state, 4, c0, c1);
}

function byteColumn(row: number, column: number, value?: number): number {
  const words = column < 4 ? LOW : HIGH;
  const shift = 8 * (column % 4);
  const current = (words[row] >>> shift) & 0xff;
  if (value !== undefined) words[row] = (words[row] & ~(0xff << shift)) | (value << shift);
  return current;
}

function generateSubstitutionBoxes(): void {
  for (let row = 0; row < 1024; row++) {
    LOW[row] = Math.imul(row & 0xff, 0x01010101);
    HIGH[row] = LOW[row];
  }
  const text = new TextEncoder().encode(GENERATOR_TEXT);
  state.set(INITIAL);
  let word = 2;
  for (let pass = 0; pass < GENERATOR_PASSES; pass++) {
    for (let row = 0; row < 256; row++) {
      for (let box = 0; box < 1024; box += 256) {
        word++;
        if (word === 3) {
          word = 0;
          loadLittleEndianWords(schedule, text, 0);
          compress();
        }
        for (let column = 0; column < 8; column++) {
          const other = box + ((state[word * 2 + (column >> 2)] >>> (8 * (column & 3))) & 0xff);
          const kept = byteColumn(box + row, column, byteColumn(other, column));
          byteColumn(other, column, kept);
        }
      }
    }
  }
}

let generated = false;

export function tiger(input: Uint8Array): Uint8Array {
  if (!generated) {
    generateSubstitutionBoxes();
    generated = true;
  }
  const padded = padWithBitLength(input, BLOCK_SIZE, 0x01, 56);
  state.set(INITIAL);
  for (let offset = 0; offset < padded.length; offset += BLOCK_SIZE) {
    loadLittleEndianWords(schedule, padded, offset);
    compress();
  }
  const out = new Uint8Array(24);
  const view = new DataView(out.buffer);
  for (let half = 0; half < 3; half++) {
    view.setInt32(half * 8, state[half * 2 + 1]);
    view.setInt32(half * 8 + 4, state[half * 2]);
  }
  return out;
}
