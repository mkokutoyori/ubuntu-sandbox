import { DISTANCE_BASE, DISTANCE_EXTRA, LENGTH_BASE, LENGTH_EXTRA, WINDOW_SIZE } from './DeflateTables';

const MIN_MATCH = 3;
const MAX_MATCH = 258;
const MAX_STORED_BLOCK = 65_535;
const STORED_BLOCK_OVERHEAD = 5;
const HASH_BUCKETS = 65_537;
const WINDOW_MASK = WINDOW_SIZE - 1;
const NOWHERE = -1;
const END_OF_BLOCK = 256;
const FIRST_LENGTH_SYMBOL = 257;
const DISTANCE_CODE_BITS = 5;
const SMALLEST_BUFFER = 256;

function fixedLiteralCode(symbol: number): { code: number; length: number } {
  if (symbol < 144) return { code: 0x30 + symbol, length: 8 };
  if (symbol < 256) return { code: 0x190 + (symbol - 144), length: 9 };
  if (symbol < 280) return { code: symbol - 256, length: 7 };
  return { code: 0xc0 + (symbol - 280), length: 8 };
}

function reversed(code: number, length: number): number {
  let bits = 0;
  for (let index = 0; index < length; index++) bits |= ((code >>> index) & 1) << (length - 1 - index);
  return bits;
}

function symbolOf(base: readonly number[], value: number): number {
  let symbol = base.length - 1;
  while (base[symbol] > value) symbol--;
  return symbol;
}

const LITERAL_CODES = Array.from({ length: 288 }, (_, symbol) => fixedLiteralCode(symbol));
const LITERAL_BITS = Uint16Array.from(LITERAL_CODES, ({ code, length }) => reversed(code, length));
const LITERAL_LENGTHS = Uint8Array.from(LITERAL_CODES, ({ length }) => length);
const DISTANCE_BITS = Uint8Array.from(DISTANCE_BASE, (_, symbol) => reversed(symbol, DISTANCE_CODE_BITS));
const LENGTH_SYMBOLS = Uint8Array.from({ length: MAX_MATCH + 1 }, (_, length) => Math.max(0, symbolOf(LENGTH_BASE, length)));

function chainLimit(level: number): number {
  if (level <= 1) return 4;
  if (level <= 3) return 8;
  if (level <= 5) return 32;
  if (level <= 7) return 128;
  return 1024;
}

class BitWriter {
  private bytes: Uint8Array;
  private written = 0;
  private bitBuffer = 0;
  private bitCount = 0;

  constructor(expected: number) {
    this.bytes = new Uint8Array(Math.max(SMALLEST_BUFFER, expected));
  }

  bits(value: number, count: number): void {
    this.bitBuffer |= value << this.bitCount;
    this.bitCount += count;
    while (this.bitCount >= 8) this.flushByte();
  }

  private flushByte(): void {
    if (this.written === this.bytes.length) this.makeRoom(1);
    this.bytes[this.written++] = this.bitBuffer & 0xff;
    this.bitBuffer >>>= 8;
    this.bitCount = Math.max(0, this.bitCount - 8);
  }

  private makeRoom(needed: number): void {
    if (this.written + needed <= this.bytes.length) return;
    const wider = new Uint8Array(Math.max(this.written + needed, this.bytes.length * 2));
    wider.set(this.bytes);
    this.bytes = wider;
  }

  alignToByte(): void {
    if (this.bitCount > 0) this.flushByte();
  }

  raw(bytes: Uint8Array): void {
    this.makeRoom(bytes.length);
    this.bytes.set(bytes, this.written);
    this.written += bytes.length;
  }

  finish(): Uint8Array {
    this.alignToByte();
    return this.bytes.slice(0, this.written);
  }
}

function syncMarker(writer: BitWriter): void {
  writer.bits(0, 1);
  writer.bits(0, 2);
  writer.alignToByte();
  writer.raw(Uint8Array.of(0, 0, 0xff, 0xff));
}

class MatchFinder {
  private readonly heads = new Int32Array(HASH_BUCKETS).fill(NOWHERE);
  private readonly before = new Int32Array(WINDOW_SIZE);
  private readonly lastHashed: number;
  length = 0;
  distance = 0;

  constructor(private readonly data: Uint8Array, private readonly limit: number) {
    this.lastHashed = data.length - MIN_MATCH;
  }

  private bucketAt(position: number): number {
    const { data } = this;
    return ((data[position] << 16) | (data[position + 1] << 8) | data[position + 2]) % HASH_BUCKETS;
  }

  search(position: number): void {
    this.length = 0;
    this.distance = 0;
    if (position > this.lastHashed) return;
    const { data, before } = this;
    const maximum = Math.min(MAX_MATCH, data.length - position);
    let best = 0;
    let candidate = this.heads[this.bucketAt(position)];
    for (let examined = 0; candidate !== NOWHERE && examined < this.limit && position - candidate <= WINDOW_SIZE; examined++) {
      if (data[candidate + best] === data[position + best]) {
        let length = 0;
        while (length < maximum && data[candidate + length] === data[position + length]) length++;
        if (length > best) {
          best = length;
          this.distance = position - candidate;
          if (length === maximum) break;
        }
      }
      candidate = before[candidate & WINDOW_MASK];
    }
    this.length = best;
  }

  remember(position: number): void {
    if (position > this.lastHashed) return;
    const bucket = this.bucketAt(position);
    this.before[position & WINDOW_MASK] = this.heads[bucket];
    this.heads[bucket] = position;
  }
}

function deflateFixed(data: Uint8Array, level: number, final: boolean, sync: boolean): Uint8Array {
  const writer = new BitWriter(data.length >>> 1);
  writer.bits(final ? 1 : 0, 1);
  writer.bits(1, 2);
  const matches = new MatchFinder(data, chainLimit(level));
  for (let position = 0; position < data.length;) {
    matches.search(position);
    const { length, distance } = matches;
    if (length < MIN_MATCH) {
      writer.bits(LITERAL_BITS[data[position]], LITERAL_LENGTHS[data[position]]);
      matches.remember(position++);
      continue;
    }
    const lengthIndex = LENGTH_SYMBOLS[length];
    writer.bits(LITERAL_BITS[FIRST_LENGTH_SYMBOL + lengthIndex], LITERAL_LENGTHS[FIRST_LENGTH_SYMBOL + lengthIndex]);
    writer.bits(length - LENGTH_BASE[lengthIndex], LENGTH_EXTRA[lengthIndex]);
    const distanceIndex = symbolOf(DISTANCE_BASE, distance);
    writer.bits(DISTANCE_BITS[distanceIndex], DISTANCE_CODE_BITS);
    writer.bits(distance - DISTANCE_BASE[distanceIndex], DISTANCE_EXTRA[distanceIndex]);
    for (const end = position + length; position < end; position++) matches.remember(position);
  }
  writer.bits(LITERAL_BITS[END_OF_BLOCK], LITERAL_LENGTHS[END_OF_BLOCK]);
  if (sync) syncMarker(writer);
  return writer.finish();
}

function storedLength(length: number, sync: boolean): number {
  return Math.max(1, Math.ceil(length / MAX_STORED_BLOCK)) * STORED_BLOCK_OVERHEAD + length + (sync && length > 0 ? STORED_BLOCK_OVERHEAD : 0);
}

function deflateStored(data: Uint8Array, final: boolean, sync: boolean): Uint8Array {
  const writer = new BitWriter(storedLength(data.length, sync));
  let offset = 0;
  do {
    const block = data.subarray(offset, offset + MAX_STORED_BLOCK);
    offset += MAX_STORED_BLOCK;
    writer.bits(final && offset >= data.length ? 1 : 0, 1);
    writer.bits(0, 2);
    writer.alignToByte();
    writer.raw(Uint8Array.of(block.length & 0xff, block.length >> 8, ~block.length & 0xff, (~block.length >> 8) & 0xff));
    writer.raw(block);
  } while (offset < data.length);
  if (sync && data.length > 0) syncMarker(writer);
  return writer.finish();
}

export function deflateSegment(data: Uint8Array, level: number, final: boolean, sync: boolean): Uint8Array {
  if (level === 0) return deflateStored(data, final, sync);
  const compressed = deflateFixed(data, level, final, sync);
  return compressed.length <= storedLength(data.length, sync) ? compressed : deflateStored(data, final, sync);
}
