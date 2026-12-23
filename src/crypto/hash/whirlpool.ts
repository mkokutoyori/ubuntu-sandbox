const BLOCK_SIZE = 64;
const ROUNDS = 10;
const REDUCTION = 0x11d;
const DIFFUSION_ROW = [1, 1, 4, 1, 8, 5, 2, 9];

const EXPONENTIAL_MINI_BOX = [0x1, 0xb, 0x9, 0xc, 0xd, 0x6, 0xf, 0x3, 0xe, 0x8, 0x7, 0x4, 0xa, 0x2, 0x5, 0x0];
const RANDOM_MINI_BOX = [0x7, 0xc, 0xb, 0xd, 0xe, 0x4, 0x9, 0xf, 0x6, 0x3, 0x8, 0xa, 0x2, 0x5, 0x1, 0x0];

function buildSubstitutionBox(): Uint8Array {
  const inverse = new Uint8Array(16);
  EXPONENTIAL_MINI_BOX.forEach((value, index) => { inverse[value] = index; });
  return Uint8Array.from({ length: 256 }, (_, byte) => {
    const high = EXPONENTIAL_MINI_BOX[byte >> 4];
    const low = inverse[byte & 15];
    const mixed = RANDOM_MINI_BOX[high ^ low];
    return (EXPONENTIAL_MINI_BOX[high ^ mixed] << 4) | inverse[low ^ mixed];
  });
}

function multiply(left: number, right: number): number {
  let product = 0;
  for (let factor = left, bits = right; bits > 0; bits >>= 1) {
    if (bits & 1) product ^= factor;
    factor = factor & 0x80 ? (factor << 1) ^ REDUCTION : factor << 1;
  }
  return product;
}

const SUBSTITUTION = buildSubstitutionBox();
const HIGH = new Int32Array(8 * 256);
const LOW = new Int32Array(8 * 256);
for (let row = 0; row < 8; row++) {
  for (let byte = 0; byte < 256; byte++) {
    for (let column = 0; column < 8; column++) {
      const value = multiply(SUBSTITUTION[byte], DIFFUSION_ROW[(column - row + 8) % 8]);
      const words = column < 4 ? HIGH : LOW;
      words[row * 256 + byte] |= value << (24 - 8 * (column % 4));
    }
  }
}

const ROUND_CONSTANTS = Int32Array.from({ length: ROUNDS * 2 }, (_, index) => {
  const at = index * 4;
  return (SUBSTITUTION[at] << 24) | (SUBSTITUTION[at + 1] << 16) | (SUBSTITUTION[at + 2] << 8) | SUBSTITUTION[at + 3];
});

function applyRound(target: Int32Array, source: Int32Array, addition: ArrayLike<number>): void {
  for (let row = 0; row < 8; row++) {
    let high = 0;
    let low = 0;
    for (let column = 0; column < 8; column++) {
      const word = source[((row - column + 8) & 7) * 2 + (column >> 2)];
      const entry = column * 256 + ((word >>> (24 - 8 * (column & 3))) & 0xff);
      high ^= HIGH[entry];
      low ^= LOW[entry];
    }
    target[row * 2] = high ^ addition[row * 2];
    target[row * 2 + 1] = low ^ addition[row * 2 + 1];
  }
}

function pad(input: Uint8Array): Uint8Array {
  const padded = new Uint8Array(Math.ceil((input.length + 33) / BLOCK_SIZE) * BLOCK_SIZE);
  padded.set(input);
  padded[input.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(input.length / 0x20000000));
  view.setUint32(padded.length - 4, (input.length << 3) >>> 0);
  return padded;
}

export function whirlpool(input: Uint8Array): Uint8Array {
  const padded = pad(input);
  const view = new DataView(padded.buffer);
  const hash = new Int32Array(16);
  const block = new Int32Array(16);
  const constant = new Int32Array(16);
  let key = new Int32Array(16);
  let state = new Int32Array(16);
  let spare = new Int32Array(16);
  for (let offset = 0; offset < padded.length; offset += BLOCK_SIZE) {
    for (let word = 0; word < 16; word++) {
      block[word] = view.getInt32(offset + word * 4);
      key[word] = hash[word];
      state[word] = block[word] ^ hash[word];
    }
    for (let round = 0; round < ROUNDS; round++) {
      constant[0] = ROUND_CONSTANTS[round * 2];
      constant[1] = ROUND_CONSTANTS[round * 2 + 1];
      applyRound(spare, key, constant);
      [key, spare] = [spare, key];
      applyRound(spare, state, key);
      [state, spare] = [spare, state];
    }
    for (let word = 0; word < 16; word++) hash[word] ^= state[word] ^ block[word];
  }
  const out = new Uint8Array(64);
  const result = new DataView(out.buffer);
  hash.forEach((word, index) => result.setInt32(index * 4, word));
  return out;
}
