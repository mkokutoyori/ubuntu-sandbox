import { DISTANCE_BASE, DISTANCE_EXTRA, LENGTH_BASE, LENGTH_EXTRA, WINDOW_SIZE } from './DeflateTables';

const CODE_LENGTH_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

const LONGEST_CODE = 15;
const LENGTH_FIELD = 4;
const LENGTH_IN_ENTRY = (1 << LENGTH_FIELD) - 1;
const END_OF_BLOCK = 256;
const FIRST_LENGTH_SYMBOL = 257;
const SMALLEST_OUTPUT = 1_024;
const NOTHING = new Uint8Array(0);

export class ZlibError extends Error {
  partial: Uint8Array | null = null;
}

export class InputExhausted extends ZlibError {
  constructor() {
    super('unexpected end of deflate stream');
  }
}

interface HuffmanTable {
  readonly entries: Uint16Array;
  readonly bits: number;
}

interface BlockTables {
  readonly literal: HuffmanTable;
  readonly distance: HuffmanTable;
}

type HuffmanKind = 'code lengths' | 'literal/lengths' | 'distances';

function longestAccepted(counts: readonly number[], kind: HuffmanKind): number {
  let longest = 0;
  for (let length = 1; length <= LONGEST_CODE; length++) if (counts[length] > 0) longest = length;
  if (longest === 0) return 0;
  let left = 1;
  for (let length = 1; length <= LONGEST_CODE; length++) {
    left = (left << 1) - counts[length];
    if (left < 0) throw new ZlibError(`invalid ${kind} set`);
  }
  if (left > 0 && (kind === 'code lengths' || longest !== 1)) throw new ZlibError(`invalid ${kind} set`);
  return longest;
}

function buildHuffman(lengths: readonly number[], kind: HuffmanKind): HuffmanTable {
  const counts = new Array<number>(LONGEST_CODE + 1).fill(0);
  for (const length of lengths) counts[length]++;
  counts[0] = 0;
  const bits = longestAccepted(counts, kind);
  const entries = new Uint16Array(1 << bits);
  const next = new Array<number>(LONGEST_CODE + 1).fill(0);
  for (let length = 1; length <= LONGEST_CODE; length++) next[length] = (next[length - 1] + counts[length - 1]) << 1;
  lengths.forEach((length, symbol) => {
    if (length === 0) return;
    const code = next[length]++;
    let first = 0;
    for (let bit = 0; bit < length; bit++) first |= ((code >>> bit) & 1) << (length - 1 - bit);
    for (let index = first; index < entries.length; index += 1 << length) entries[index] = (symbol << LENGTH_FIELD) | length;
  });
  return { entries, bits };
}

const FIXED_TABLES: BlockTables = {
  literal: buildHuffman(Array.from({ length: 288 }, (_, symbol) => (symbol < 144 ? 8 : symbol < 256 ? 9 : symbol < 280 ? 7 : 8)), 'literal/lengths'),
  distance: buildHuffman(new Array<number>(32).fill(5), 'distances'),
};

class BitReader {
  private bytes: Uint8Array = NOTHING;
  private position = 0;
  private bitBuffer = 0;
  private bitCount = 0;

  feed(chunk: Uint8Array): void {
    const unread = this.bytes.length - this.position;
    const joined = new Uint8Array(unread + chunk.length);
    joined.set(this.bytes.subarray(this.position));
    joined.set(chunk, unread);
    this.bytes = joined;
    this.position = 0;
  }

  get unreadLength(): number {
    return this.bytes.length - this.position;
  }

  takeUnread(): Uint8Array {
    const unread = this.bytes.subarray(this.position);
    this.bytes = NOTHING;
    this.position = 0;
    return unread;
  }

  private refill(): void {
    while (this.bitCount <= 24 && this.position < this.bytes.length) {
      this.bitBuffer |= this.bytes[this.position++] << this.bitCount;
      this.bitCount += 8;
    }
  }

  private drop(count: number): void {
    this.bitBuffer = count === 32 ? 0 : this.bitBuffer >>> count;
    this.bitCount -= count;
  }

  bits(count: number): number {
    if (this.bitCount < count) this.refill();
    if (this.bitCount < count) throw new InputExhausted();
    const value = this.bitBuffer & ((1 << count) - 1);
    this.drop(count);
    return value;
  }

  symbol(table: HuffmanTable): number {
    if (this.bitCount < LONGEST_CODE) this.refill();
    const entry = table.entries[this.bitBuffer & (table.entries.length - 1)];
    const length = entry & LENGTH_IN_ENTRY;
    if (length === 0 || length > this.bitCount) {
      if (length > 0 || this.bitCount < LONGEST_CODE) throw new InputExhausted();
      throw new ZlibError('invalid huffman code');
    }
    this.drop(length);
    return entry >>> LENGTH_FIELD;
  }

  returnWholeBytes(): void {
    this.position -= this.bitCount >>> 3;
    this.bitCount &= 7;
    this.bitBuffer &= (1 << this.bitCount) - 1;
  }

  alignToByte(): void {
    this.returnWholeBytes();
    this.bitBuffer = 0;
    this.bitCount = 0;
  }

  takeBytes(count: number): Uint8Array {
    if (count > this.unreadLength) throw new InputExhausted();
    this.position += count;
    return this.bytes.subarray(this.position - count, this.position);
  }

  mark(into: BitMark): void {
    into.position = this.position;
    into.bitBuffer = this.bitBuffer;
    into.bitCount = this.bitCount;
  }

  reset(mark: BitMark): void {
    this.position = mark.position;
    this.bitBuffer = mark.bitBuffer;
    this.bitCount = mark.bitCount;
  }
}

interface BitMark {
  position: number;
  bitBuffer: number;
  bitCount: number;
}

function dynamicTables(reader: BitReader): BlockTables {
  const literalCount = reader.bits(5) + 257;
  const distanceCount = reader.bits(5) + 1;
  const codeLengthCount = reader.bits(4) + 4;
  if (literalCount > 286 || distanceCount > 30) throw new ZlibError('too many length or distance symbols');
  const codeLengthLengths = new Array<number>(19).fill(0);
  for (let index = 0; index < codeLengthCount; index++) codeLengthLengths[CODE_LENGTH_ORDER[index]] = reader.bits(3);
  const codeLengthTable = buildHuffman(codeLengthLengths, 'code lengths');
  const lengths: number[] = [];
  while (lengths.length < literalCount + distanceCount) {
    const symbol = reader.symbol(codeLengthTable);
    if (symbol < 16) {
      lengths.push(symbol);
      continue;
    }
    let repeat: number;
    let value = 0;
    if (symbol === 16) {
      if (lengths.length === 0) throw new ZlibError('invalid bit length repeat');
      value = lengths[lengths.length - 1];
      repeat = 3 + reader.bits(2);
    } else if (symbol === 17) {
      repeat = 3 + reader.bits(3);
    } else {
      repeat = 11 + reader.bits(7);
    }
    if (lengths.length + repeat > literalCount + distanceCount) throw new ZlibError('invalid bit length repeat');
    for (let count = 0; count < repeat; count++) lengths.push(value);
  }
  if (lengths[END_OF_BLOCK] === 0) throw new ZlibError('invalid code -- missing end-of-block');
  return { literal: buildHuffman(lengths.slice(0, literalCount), 'literal/lengths'), distance: buildHuffman(lengths.slice(literalCount), 'distances') };
}

class Output {
  private bytes = NOTHING;
  private end = 0;
  private start = 0;

  begin(): void {
    if (this.end > WINDOW_SIZE) {
      this.bytes.copyWithin(0, this.end - WINDOW_SIZE, this.end);
      this.end = WINDOW_SIZE;
    }
    this.start = this.end;
  }

  get written(): number {
    return this.end - this.start;
  }

  sinceBeginning(): Uint8Array {
    return this.bytes.slice(this.start, this.end);
  }

  private makeRoom(needed: number): void {
    if (this.end + needed <= this.bytes.length) return;
    const wider = new Uint8Array(Math.max(SMALLEST_OUTPUT, this.end + needed, this.bytes.length * 2));
    wider.set(this.bytes.subarray(0, this.end));
    this.bytes = wider;
  }

  byte(value: number): void {
    if (this.end === this.bytes.length) this.makeRoom(1);
    this.bytes[this.end++] = value;
  }

  append(taken: Uint8Array): void {
    this.makeRoom(taken.length);
    this.bytes.set(taken, this.end);
    this.end += taken.length;
  }

  repeat(distance: number, length: number): void {
    this.makeRoom(length);
    const { bytes } = this;
    for (const end = this.end + length; this.end < end; this.end++) bytes[this.end] = bytes[this.end - distance];
  }
}

type InflateState = 'block-header' | 'stored' | 'codes' | 'done';

export class Inflater {
  private readonly reader = new BitReader();
  private readonly output = new Output();
  private readonly committed: BitMark = { position: 0, bitBuffer: 0, bitCount: 0 };
  private state: InflateState = 'block-header';
  private finalBlock = false;
  private tables: BlockTables = FIXED_TABLES;
  private storedRemaining = 0;
  private produced = 0;
  private received = 0;

  constructor(private readonly maxOutput = Number.MAX_SAFE_INTEGER) {}

  get finished(): boolean {
    return this.state === 'done';
  }

  get consumedBytes(): number {
    return this.received - this.reader.unreadLength;
  }

  takeUnread(): Uint8Array {
    return this.reader.takeUnread();
  }

  write(chunk: Uint8Array): Uint8Array {
    this.received += chunk.length;
    this.reader.feed(chunk);
    this.output.begin();
    const { reader, committed } = this;
    reader.mark(committed);
    try {
      while (this.state !== 'done') {
        this.step();
        reader.mark(committed);
      }
    } catch (error) {
      if (!(error instanceof InputExhausted)) {
        if (error instanceof ZlibError) error.partial = this.output.sinceBeginning();
        throw error;
      }
      reader.reset(committed);
    }
    reader.returnWholeBytes();
    this.produced += this.output.written;
    return this.output.sinceBeginning();
  }

  private room(): number {
    return this.maxOutput - this.produced - this.output.written;
  }

  private overflow(): never {
    throw new ZlibError('inflated data exceeds limit');
  }

  private endOfBlock(): void {
    if (this.finalBlock) {
      this.reader.alignToByte();
      this.state = 'done';
    } else this.state = 'block-header';
  }

  private step(): void {
    if (this.state === 'block-header') this.openBlock();
    else if (this.state === 'stored') this.copyStored();
    else this.decodeSymbol();
  }

  private openBlock(): void {
    const { reader } = this;
    const final = reader.bits(1) === 1;
    const type = reader.bits(2);
    if (type === 0) {
      reader.alignToByte();
      const header = reader.takeBytes(4);
      const length = header[0] | (header[1] << 8);
      const complement = header[2] | (header[3] << 8);
      if ((length ^ 0xffff) !== complement) throw new ZlibError('stored block length mismatch');
      this.storedRemaining = length;
      this.state = 'stored';
    } else if (type === 1 || type === 2) {
      this.tables = type === 1 ? FIXED_TABLES : dynamicTables(reader);
      this.state = 'codes';
    } else throw new ZlibError('invalid block type');
    this.finalBlock = final;
    if (this.state === 'stored' && this.storedRemaining === 0) this.endOfBlock();
  }

  private copyStored(): void {
    const taken = this.reader.takeBytes(Math.min(this.storedRemaining, this.reader.unreadLength));
    if (taken.length === 0) throw new InputExhausted();
    const room = this.room();
    this.output.append(taken.length > room ? taken.subarray(0, room + 1) : taken);
    if (taken.length > room) this.overflow();
    this.storedRemaining -= taken.length;
    if (this.storedRemaining === 0) this.endOfBlock();
  }

  private decodeSymbol(): void {
    const { reader, output, tables } = this;
    const symbol = reader.symbol(tables.literal);
    if (symbol < END_OF_BLOCK) {
      output.byte(symbol);
      if (this.room() < 0) this.overflow();
      return;
    }
    if (symbol === END_OF_BLOCK) {
      this.endOfBlock();
      return;
    }
    const lengthIndex = symbol - FIRST_LENGTH_SYMBOL;
    if (lengthIndex >= LENGTH_BASE.length) throw new ZlibError('invalid length symbol');
    const length = LENGTH_BASE[lengthIndex] + reader.bits(LENGTH_EXTRA[lengthIndex]);
    const distanceIndex = reader.symbol(tables.distance);
    if (distanceIndex >= DISTANCE_BASE.length) throw new ZlibError('invalid distance symbol');
    const distance = DISTANCE_BASE[distanceIndex] + reader.bits(DISTANCE_EXTRA[distanceIndex]);
    if (distance > this.produced + output.written) throw new ZlibError('distance too far back');
    const room = this.room();
    output.repeat(distance, Math.min(length, room + 1));
    if (length > room) this.overflow();
  }
}
