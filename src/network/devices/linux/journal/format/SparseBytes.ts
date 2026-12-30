import { inPages, PAGE_BYTES as PAGE, PAGE_SHIFT, type PagedBytes } from '@/network/core/PagedBytes';

const WORD = 4;
const WORD_RADIX = 0x100000000;
const PAGE_WORDS = PAGE / WORD;
const PAGE_OF_WORD = PAGE_SHIFT - 2;
const WORD_IN_PAGE = PAGE_WORDS - 1;
const GROUP_SHIFT = 5;
const GROUP_BITS = 1 << GROUP_SHIFT;
const BIT_IN_GROUP = GROUP_BITS - 1;
const GROUPS = PAGE_WORDS / GROUP_BITS;
const PRESENT = 0;
const BEFORE = GROUPS;
const VALUES = 2 * GROUPS;
const ROOM_FOR_INSERTS = 64;
const SCATTERED_LENGTH = 2 * 48;
const WORTH_PACKING = (PAGE_WORDS * 3) / 4;
const PAGES_BEING_WRITTEN = 4;

function setBits(bits: number): number {
  const pairs = bits - ((bits >>> 1) & 0x55555555);
  const nibbles = (pairs & 0x33333333) + ((pairs >>> 2) & 0x33333333);
  return Math.imul((nibbles + (nibbles >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

function wordsOf(bytes: Uint8Array): Uint32Array {
  const whole = bytes.byteOffset % WORD === 0 && bytes.length % WORD === 0;
  const aligned = whole ? bytes : new Uint8Array(Math.ceil(bytes.length / WORD) * WORD);
  if (!whole) aligned.set(bytes);
  return new Uint32Array(aligned.buffer, aligned.byteOffset, aligned.length / WORD);
}

function writtenWords(words: Uint32Array): number {
  let written = 0;
  for (let word = 0; word < words.length; word++) if (words[word] !== 0) written++;
  return written;
}

function scatter(words: Uint32Array): number[] {
  const scattered: number[] = [];
  for (let word = 0; word < words.length; word++) if (words[word] !== 0) scattered.push(word, words[word]);
  return scattered;
}

function indexIn(scattered: readonly number[], inPage: number): number {
  for (let index = 0; index < scattered.length; index += 2) if (scattered[index] === inPage) return index;
  return -1;
}

function heldBy(packed: Uint32Array): number {
  return packed[BEFORE + GROUPS - 1] + setBits(packed[PRESENT + GROUPS - 1]);
}

function placeIn(packed: Uint32Array, inPage: number): number {
  const group = inPage >>> GROUP_SHIFT;
  return packed[BEFORE + group] + setBits(packed[PRESENT + group] & ((1 << (inPage & BIT_IN_GROUP)) - 1));
}

function pack(words: Uint32Array, written: number, room: number): Uint32Array {
  const packed = new Uint32Array(VALUES + written + room);
  let held = 0;
  for (let group = 0; group < GROUPS; group++) {
    packed[BEFORE + group] = held;
    let present = 0;
    const first = group << GROUP_SHIFT;
    const end = Math.min(first + GROUP_BITS, words.length);
    for (let word = first; word < end; word++) {
      if (words[word] === 0) continue;
      present |= 1 << (word & BIT_IN_GROUP);
      packed[VALUES + held++] = words[word];
    }
    packed[PRESENT + group] = present;
  }
  return packed;
}

function unpackInto(packed: Uint32Array, first: number, count: number, out: Uint32Array, start: number): void {
  const end = first + count;
  let at = VALUES + placeIn(packed, first);
  for (let word = first; word < end;) {
    const present = packed[PRESENT + (word >>> GROUP_SHIFT)];
    const groupEnd = Math.min(end, (word | BIT_IN_GROUP) + 1);
    if (present === 0) word = groupEnd;
    for (; word < groupEnd; word++) if ((present & (1 << (word & BIT_IN_GROUP))) !== 0) out[start + word - first] = packed[at++];
  }
}

function gatherInto(scattered: readonly number[], first: number, count: number, out: Uint32Array, start: number): void {
  for (let index = 0; index < scattered.length; index += 2) {
    const word = scattered[index] - first;
    if (word >= 0 && word < count) out[start + word] = scattered[index + 1];
  }
}

export class SparseBytes {
  private plain: (Uint32Array | null)[] = [];
  private packed: (Uint32Array | null)[] = [];
  private scattered: (number[] | null)[] = [];
  private beingWritten: number[] = [];
  private logicalCapacity: number;

  constructor(private readonly initialCapacity: number) {
    this.logicalCapacity = initialCapacity;
  }

  get capacity(): number {
    return this.logicalCapacity;
  }

  ensure(length: number): void {
    while (this.logicalCapacity < length) this.logicalCapacity *= 2;
  }

  load(content: Uint8Array | PagedBytes): void {
    const { length, pages } = inPages(content);
    this.plain = [];
    this.packed = [];
    this.scattered = [];
    this.beingWritten = [];
    this.logicalCapacity = Math.max(this.initialCapacity, length);
    for (const [page, bytes] of pages) {
      const held = wordsOf(bytes);
      const written = writtenWords(held);
      if (written > WORTH_PACKING) {
        const kept = new Uint32Array(PAGE_WORDS);
        kept.set(held);
        this.keep(page, kept, null, null);
      } else if (written > 0) this.keepSettled(page, held, written, 0);
    }
  }

  u8(offset: number): number {
    return (this.word(Math.floor(offset / WORD)) >>> (8 * (offset % WORD))) & 0xff;
  }

  setU8(offset: number, value: number): void {
    const word = Math.floor(offset / WORD);
    const shift = 8 * (offset % WORD);
    this.setWord(word, ((this.word(word) & ~(0xff << shift)) | ((value & 0xff) << shift)) >>> 0);
  }

  u32(offset: number): number {
    if (offset % WORD === 0) return this.word(offset / WORD);
    return (this.u8(offset) | (this.u8(offset + 1) << 8) | (this.u8(offset + 2) << 16) | (this.u8(offset + 3) << 24)) >>> 0;
  }

  setU32(offset: number, value: number): void {
    if (offset % WORD === 0) this.setWord(offset / WORD, value >>> 0);
    else for (let byte = 0; byte < WORD; byte++) this.setU8(offset + byte, (value >>> (8 * byte)) & 0xff);
  }

  u64(offset: number): number {
    const high = this.u32(offset + WORD);
    return high === 0 ? this.u32(offset) : high * WORD_RADIX + this.u32(offset);
  }

  setU64(offset: number, value: number): void {
    this.setU32(offset, value % WORD_RADIX);
    this.setU32(offset + WORD, Math.floor(value / WORD_RADIX));
  }

  bigU64(offset: number): bigint {
    return (BigInt(this.u32(offset + WORD)) << 32n) | BigInt(this.u32(offset));
  }

  setBigU64(offset: number, value: bigint): void {
    this.setU32(offset, Number(value & 0xffffffffn));
    this.setU32(offset + WORD, Number((value >> 32n) & 0xffffffffn));
  }

  set(bytes: Uint8Array, offset: number): void {
    let index = 0;
    while (index < bytes.length && (offset + index) % WORD !== 0) this.setU8(offset + index, bytes[index++]);
    for (; index + WORD <= bytes.length; index += WORD) {
      this.setWord((offset + index) / WORD, (bytes[index] | (bytes[index + 1] << 8) | (bytes[index + 2] << 16) | (bytes[index + 3] << 24)) >>> 0);
    }
    while (index < bytes.length) this.setU8(offset + index, bytes[index++]);
  }

  slice(offset: number, length: number): Uint8Array {
    const out = new Uint8Array(Math.max(0, Math.min(offset + length, this.logicalCapacity) - offset));
    if (offset % WORD === 0 && out.length >= PAGE) {
      const words = Math.floor(out.length / WORD);
      this.readWords(offset, words, new Uint32Array(out.buffer, 0, words));
      for (let index = words * WORD; index < out.length; index++) out[index] = this.u8(offset + index);
      return out;
    }
    let index = 0;
    while (index < out.length && (offset + index) % WORD !== 0) out[index] = this.u8(offset + index++);
    for (; index < out.length; index += WORD) {
      const value = this.word((offset + index) / WORD);
      out[index] = value;
      out[index + 1] = value >>> 8;
      out[index + 2] = value >>> 16;
      out[index + 3] = value >>> 24;
    }
    return out;
  }

  readWords(offset: number, count: number, out: Uint32Array): void {
    let at = offset / WORD;
    for (let done = 0; done < count;) {
      const page = at >>> PAGE_OF_WORD;
      const first = at & WORD_IN_PAGE;
      const wanted = Math.min(count - done, PAGE_WORDS - first);
      const plain = this.plain[page];
      const packed = this.packed[page];
      if (plain != null) for (let word = 0; word < wanted; word++) out[done + word] = plain[first + word];
      else {
        out.fill(0, done, done + wanted);
        if (packed != null) unpackInto(packed, first, wanted, out, done);
        else gatherInto(this.scattered[page] ?? [], first, wanted, out, done);
      }
      done += wanted;
      at += wanted;
    }
  }

  private word(at: number): number {
    const page = at >>> PAGE_OF_WORD;
    const plain = this.plain[page];
    if (plain != null) return plain[at & WORD_IN_PAGE];
    const packed = this.packed[page];
    if (packed == null) return this.scatteredWord(page, at & WORD_IN_PAGE);
    const inPage = at & WORD_IN_PAGE;
    const present = packed[PRESENT + (inPage >>> GROUP_SHIFT)];
    return (present & (1 << (at & BIT_IN_GROUP))) === 0 ? 0 : packed[VALUES + placeIn(packed, inPage)];
  }

  private scatteredWord(page: number, inPage: number): number {
    const scattered = this.scattered[page];
    if (scattered == null) return 0;
    const index = indexIn(scattered, inPage);
    return index < 0 ? 0 : scattered[index + 1];
  }

  private setWord(at: number, value: number): void {
    const page = at >>> PAGE_OF_WORD;
    const inPage = at & WORD_IN_PAGE;
    const plain = this.plain[page];
    if (plain != null) {
      plain[inPage] = value;
      return;
    }
    const packed = this.packed[page];
    if (packed != null) this.setPackedWord(page, packed, inPage, value);
    else this.setScatteredWord(page, inPage, value);
  }

  private setScatteredWord(page: number, inPage: number, value: number): void {
    const scattered = this.scattered[page];
    const index = scattered == null ? -1 : indexIn(scattered, inPage);
    if (scattered != null && index >= 0) scattered[index + 1] = value;
    else if (value === 0) return;
    else if (scattered == null) this.keep(page, null, null, [inPage, value]);
    else if (scattered.length < SCATTERED_LENGTH) scattered.push(inPage, value);
    else this.startPage(page)[inPage] = value;
  }

  private setPackedWord(page: number, packed: Uint32Array, inPage: number, value: number): void {
    const group = inPage >>> GROUP_SHIFT;
    const bit = 1 << (inPage & BIT_IN_GROUP);
    const present = packed[PRESENT + group];
    const at = VALUES + placeIn(packed, inPage);
    if ((present & bit) !== 0) {
      packed[at] = value;
      return;
    }
    if (value === 0) return;
    const end = VALUES + heldBy(packed);
    if (end - VALUES >= WORTH_PACKING) {
      this.unpacked(page, packed)[inPage] = value;
      return;
    }
    const roomy = end < packed.length ? packed : this.widened(page, packed);
    roomy.copyWithin(at + 1, at, end);
    roomy[at] = value;
    roomy[PRESENT + group] = present | bit;
    for (let after = group + 1; after < GROUPS; after++) roomy[BEFORE + after]++;
  }

  private widened(page: number, packed: Uint32Array): Uint32Array {
    const wider = new Uint32Array(packed.length + ROOM_FOR_INSERTS);
    wider.set(packed);
    this.packed[page] = wider;
    return wider;
  }

  private unpacked(page: number, packed: Uint32Array): Uint32Array {
    const words = new Uint32Array(PAGE_WORDS);
    unpackInto(packed, 0, PAGE_WORDS, words, 0);
    this.keep(page, words, null, null);
    return words;
  }

  private startPage(page: number): Uint32Array {
    if (this.beingWritten.length === PAGES_BEING_WRITTEN) this.settle(this.beingWritten.shift() as number);
    this.beingWritten.push(page);
    const words = new Uint32Array(PAGE_WORDS);
    gatherInto(this.scattered[page] ?? [], 0, PAGE_WORDS, words, 0);
    this.keep(page, words, null, null);
    return words;
  }

  private settle(page: number): void {
    const words = this.plain[page];
    if (words == null) return;
    const written = writtenWords(words);
    if (written <= WORTH_PACKING) this.keepSettled(page, words, written, ROOM_FOR_INSERTS);
  }

  private keepSettled(page: number, words: Uint32Array, written: number, room: number): void {
    if (2 * written < SCATTERED_LENGTH) this.keep(page, null, null, scatter(words));
    else this.keep(page, null, pack(words, written, room), null);
  }

  private keep(page: number, plain: Uint32Array | null, packed: Uint32Array | null, scattered: number[] | null): void {
    while (this.plain.length <= page) {
      this.plain.push(null);
      this.packed.push(null);
      this.scattered.push(null);
    }
    this.plain[page] = plain;
    this.packed[page] = packed;
    this.scattered[page] = scattered;
  }
}
