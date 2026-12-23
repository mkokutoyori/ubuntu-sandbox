import { utf8ToBytes } from '@/crypto/encoding';

interface BlockPlan {
  readonly correction: number;
  readonly blocks: readonly (readonly [count: number, data: number])[];
}

const MEDIUM_PLANS: readonly BlockPlan[] = [
  { correction: 10, blocks: [[1, 16]] }, { correction: 16, blocks: [[1, 28]] }, { correction: 26, blocks: [[1, 44]] },
  { correction: 18, blocks: [[2, 32]] }, { correction: 24, blocks: [[2, 43]] }, { correction: 16, blocks: [[4, 27]] },
  { correction: 18, blocks: [[4, 31]] }, { correction: 22, blocks: [[2, 38], [2, 39]] }, { correction: 22, blocks: [[3, 36], [2, 37]] },
  { correction: 26, blocks: [[4, 43], [1, 44]] }, { correction: 30, blocks: [[1, 50], [4, 51]] }, { correction: 22, blocks: [[6, 36], [2, 37]] },
  { correction: 22, blocks: [[8, 37], [1, 38]] }, { correction: 24, blocks: [[4, 40], [5, 41]] },
];

const ALIGNMENTS: readonly (readonly number[])[] = [
  [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50], [6, 30, 54], [6, 32, 58], [6, 34, 62],
  [6, 26, 46, 66],
];

const BYTE_MODE = 0b0100;
const PADDING = [0xec, 0x11];
const FORMAT_GENERATOR = 0x537;
const FORMAT_MASK = 0x5412;
const VERSION_GENERATOR = 0x1f25;
const MEDIUM_LEVEL_BITS = 0b00;

const EXPONENTS = new Uint8Array(512);
const LOGARITHMS = new Uint8Array(256);
for (let exponent = 0, value = 1; exponent < 255; exponent++) {
  EXPONENTS[exponent] = value;
  EXPONENTS[exponent + 255] = value;
  LOGARITHMS[value] = exponent;
  value = value < 128 ? value << 1 : (value << 1) ^ 0x11d;
}

const product = (a: number, b: number): number => (a === 0 || b === 0 ? 0 : EXPONENTS[LOGARITHMS[a] + LOGARITHMS[b]]);

function correctionOf(data: readonly number[], length: number): number[] {
  let generator = [1];
  for (let degree = 0; degree < length; degree++) {
    const next = [...generator, 0];
    generator.forEach((coefficient, index) => { next[index + 1] ^= product(coefficient, EXPONENTS[degree]); });
    generator = next;
  }
  const remainder = [...data, ...new Array<number>(length).fill(0)];
  for (let index = 0; index < data.length; index++) {
    const lead = remainder[index];
    generator.forEach((coefficient, offset) => { remainder[index + offset] ^= product(coefficient, lead); });
  }
  return remainder.slice(data.length);
}

const capacityOf = (plan: BlockPlan): number => plan.blocks.reduce((sum, [count, data]) => sum + count * data, 0);

const lengthBits = (version: number): number => (version < 10 ? 8 : 16);

function codewordsOf(bytes: Uint8Array, version: number, plan: BlockPlan): number[] {
  const bits: number[] = [];
  const push = (value: number, width: number): void => { for (let shift = width - 1; shift >= 0; shift--) bits.push((value >> shift) & 1); };
  push(BYTE_MODE, 4);
  push(bytes.length, lengthBits(version));
  for (const byte of bytes) push(byte, 8);
  const capacity = capacityOf(plan) * 8;
  push(0, Math.min(4, capacity - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);
  const data: number[] = [];
  for (let index = 0; index < bits.length; index += 8) data.push(parseInt(bits.slice(index, index + 8).join(''), 2));
  for (let index = 0; data.length < capacity / 8; index++) data.push(PADDING[index % 2]);

  const blocks: number[][] = [];
  let offset = 0;
  for (const [count, length] of plan.blocks) {
    for (let index = 0; index < count; index++, offset += length) blocks.push(data.slice(offset, offset + length));
  }
  const corrections = blocks.map((block) => correctionOf(block, plan.correction));
  const woven = (columns: readonly number[][]): number[] => Array.from({ length: Math.max(...columns.map((column) => column.length)) })
    .flatMap((_, row) => columns.filter((column) => row < column.length).map((column) => column[row]));
  return [...woven(blocks), ...woven(corrections)];
}

const MASKS: readonly ((row: number, column: number) => boolean)[] = [
  (r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (_, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0, (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

function withRemainder(value: number, generator: number, bits: number): number {
  let remainder = value << bits;
  for (let shift = 31 - Math.clz32(remainder); shift >= bits; shift = remainder === 0 ? -1 : 31 - Math.clz32(remainder)) remainder ^= generator << (shift - bits);
  return (value << bits) | remainder;
}

class Matrix {
  readonly cells: boolean[][];
  private readonly reserved: boolean[][];

  constructor(readonly version: number, readonly size: number) {
    this.cells = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
    this.reserved = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
    for (const [row, column] of [[0, 0], [0, size - 7], [size - 7, 0]]) this.finder(row, column);
    for (let index = 8; index < size - 8; index++) {
      this.set(6, index, index % 2 === 0);
      this.set(index, 6, index % 2 === 0);
    }
    const centres = ALIGNMENTS[version - 1];
    const last = centres[centres.length - 1];
    const underFinder = (row: number, column: number): boolean => (row === 6 && (column === 6 || column === last)) || (row === last && column === 6);
    for (const row of centres) for (const column of centres) if (!underFinder(row, column)) this.alignment(row, column);
    this.format(0);
    this.versionBlocks();
  }

  private set(row: number, column: number, dark: boolean): void {
    this.cells[row][column] = dark;
    this.reserved[row][column] = true;
  }

  private finder(top: number, left: number): void {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const [row, column] = [top + r, left + c];
        if (row < 0 || column < 0 || row >= this.size || column >= this.size) continue;
        const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3));
        this.set(row, column, ring <= 3 && ring !== 2);
      }
    }
  }

  private alignment(row: number, column: number): void {
    for (let r = -2; r <= 2; r++) for (let c = -2; c <= 2; c++) this.set(row + r, column + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
  }

  format(mask: number): void {
    const bits = withRemainder((MEDIUM_LEVEL_BITS << 3) | mask, FORMAT_GENERATOR, 10) ^ FORMAT_MASK;
    for (let index = 0; index < 15; index++) {
      const dark = ((bits >> index) & 1) === 1;
      if (index < 6) this.set(index, 8, dark);
      else if (index < 8) this.set(index + 1, 8, dark);
      else this.set(this.size - 15 + index, 8, dark);
      if (index < 8) this.set(8, this.size - 1 - index, dark);
      else if (index === 8) this.set(8, 7, dark);
      else this.set(8, 14 - index, dark);
    }
    this.set(this.size - 8, 8, true);
  }

  private versionBlocks(): void {
    if (this.version < 7) return;
    const bits = withRemainder(this.version, VERSION_GENERATOR, 12);
    for (let index = 0; index < 18; index++) {
      const dark = ((bits >> index) & 1) === 1;
      this.set(Math.floor(index / 3), this.size - 11 + (index % 3), dark);
      this.set(this.size - 11 + (index % 3), Math.floor(index / 3), dark);
    }
  }

  fill(codewords: readonly number[]): void {
    let bit = 0;
    let upward = true;
    for (let right = this.size - 1; right > 0; right -= 2) {
      if (right === 6) right--;
      for (let step = 0; step < this.size; step++) {
        const row = upward ? this.size - 1 - step : step;
        for (const column of [right, right - 1]) {
          if (this.reserved[row][column]) continue;
          this.cells[row][column] = ((codewords[bit >> 3] ?? 0) >> (7 - (bit & 7)) & 1) === 1;
          bit++;
        }
      }
      upward = !upward;
    }
  }

  mask(index: number): void {
    for (let row = 0; row < this.size; row++) {
      for (let column = 0; column < this.size; column++) {
        if (!this.reserved[row][column] && MASKS[index](row, column)) this.cells[row][column] = !this.cells[row][column];
      }
    }
  }

  penalty(): number {
    const lines = [...this.cells, ...this.cells.map((_, column) => this.cells.map((row) => row[column]))];
    let total = 0;
    for (const line of lines) {
      const text = line.map((dark) => (dark ? '1' : '0')).join('');
      for (const run of text.match(/1+|0+/g) ?? []) if (run.length >= 5) total += run.length - 2;
      for (let index = 0; index + 11 <= text.length; index++) {
        const window = text.slice(index, index + 11);
        if (window === '10111010000' || window === '00001011101') total += 40;
      }
    }
    for (let row = 0; row + 1 < this.size; row++) {
      for (let column = 0; column + 1 < this.size; column++) {
        const dark = this.cells[row][column];
        if (this.cells[row][column + 1] === dark && this.cells[row + 1][column] === dark && this.cells[row + 1][column + 1] === dark) total += 3;
      }
    }
    const share = (this.cells.flat().filter(Boolean).length * 100) / (this.size * this.size);
    return total + Math.floor(Math.abs(share - 50) / 5) * 10;
  }
}

export function qrCode(text: string): readonly (readonly boolean[])[] | null {
  const bytes = utf8ToBytes(text);
  const version = MEDIUM_PLANS.findIndex((plan, index) => 4 + lengthBits(index + 1) + bytes.length * 8 <= capacityOf(plan) * 8) + 1;
  if (version === 0) return null;
  const matrix = new Matrix(version, 17 + 4 * version);
  matrix.fill(codewordsOf(bytes, version, MEDIUM_PLANS[version - 1]));
  let best = { mask: 0, penalty: Infinity };
  for (let mask = 0; mask < MASKS.length; mask++) {
    matrix.mask(mask);
    matrix.format(mask);
    const penalty = matrix.penalty();
    if (penalty < best.penalty) best = { mask, penalty };
    matrix.mask(mask);
  }
  matrix.mask(best.mask);
  matrix.format(best.mask);
  return matrix.cells;
}
