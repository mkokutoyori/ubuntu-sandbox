import { printableByte } from './TcpdumpHex';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

export const REDIS_PORT = 6379;

const TRUNCATED = ' [|resp]';
const INT_MAX = 2147483647;

class Printer {
  out = '';

  constructor(private readonly bytes: readonly number[]) {}

  private u8(at: number): number {
    if (at < 0 || at >= this.bytes.length) throw new LongjmpTruncated();
    return this.bytes[at];
  }

  private lcheck(total: number, needed: number): void {
    if (total < needed) throw new Truncated();
  }

  private segment(at: number, length: number): void {
    this.out += ' "';
    let i = 0;
    for (; i < length && at + i < this.bytes.length; i++) this.out += printableByte(this.bytes[at + i]);
    if (i < length) throw new Truncated();
    this.out += '"';
  }

  private findCrlf(at: number, length: number): { at: number; length: number } {
    let cursor = at;
    let left = length;
    for (;;) {
      this.lcheck(left, 2);
      if (cursor + 2 > this.bytes.length) throw new Truncated();
      if (this.u8(cursor) === 0x0d && this.u8(cursor + 1) === 0x0a) break;
      cursor++;
      left--;
    }
    return { at: cursor, length: left };
  }

  private findCrOrLf(at: number, length: number): { at: number; length: number } {
    let cursor = at;
    let left = length;
    for (;;) {
      this.lcheck(left, 1);
      if (this.u8(cursor) === 0x0d || this.u8(cursor) === 0x0a) break;
      cursor++;
      left--;
    }
    return { at: cursor, length: left };
  }

  private consumeCrOrLf(at: number, length: number): { at: number; length: number } {
    let cursor = at;
    let left = length;
    let found = false;
    for (;;) {
      if (left === 0 || cursor >= this.bytes.length) {
        if (found) break;
        throw new Truncated();
      }
      if (this.u8(cursor) !== 0x0d && this.u8(cursor) !== 0x0a) break;
      found = true;
      cursor++;
      left--;
    }
    return { at: cursor, length: left };
  }

  private lengthOf(at: number, length: number): { value: number; end: number; consumed: number } {
    let cursor = at;
    let left = length;
    let tooLarge = false;
    let negative = false;
    const bail = (code: number): { value: number; end: number; consumed: number } => ({ value: code, end: cursor, consumed: cursor - at });
    if (left === 0) return bail(-2);
    if (this.u8(cursor) === 0x2d) {
      negative = true;
      cursor++;
      left--;
    }
    let result = 0;
    let sawDigit = false;
    for (;;) {
      if (left === 0) return bail(-2);
      const c = this.u8(cursor);
      if (!(c >= 0x30 && c <= 0x39)) {
        if (!sawDigit) {
          cursor++;
          return bail(-5);
        }
        break;
      }
      const digit = c - 0x30;
      if (result > Math.floor(INT_MAX / 10)) {
        tooLarge = true;
      } else {
        result *= 10;
        if (result === Math.floor(INT_MAX / 10) * 10 && digit > INT_MAX % 10) tooLarge = true;
        else result += digit;
      }
      cursor++;
      left--;
      sawDigit = true;
    }
    if (this.u8(cursor) !== 0x0d) {
      cursor++;
      return bail(-5);
    }
    cursor++;
    left--;
    if (left === 0) return bail(-2);
    if (this.u8(cursor) !== 0x0a) {
      cursor++;
      return bail(-5);
    }
    cursor++;
    left--;
    if (negative) {
      if (tooLarge || result !== 1) return bail(-4);
      result = -1;
    }
    return { value: tooLarge ? -3 : result, end: cursor, consumed: cursor - at };
  }

  private line(at: number, length: number): number {
    const cursor = at + 1;
    const found = this.findCrlf(cursor, length - 1);
    const size = found.at - cursor;
    this.segment(cursor, size);
    return 1 + size + 2;
  }

  private bulkString(at: number, length: number): number {
    let cursor = at + 1;
    let left = length - 1;
    const parsed = this.lengthOf(cursor, left);
    left -= parsed.consumed;
    cursor = parsed.end;
    const size = parsed.value;
    if (size >= 0) {
      if (size === 0) {
        this.out += ' empty';
      } else {
        this.lcheck(left, size);
        if (size !== 0 && cursor + size > this.bytes.length) throw new Truncated();
        this.segment(cursor, size);
        cursor += size;
        left -= size;
      }
      const found = this.findCrlf(cursor, left);
      cursor = found.at + 2;
      left = found.length - 2;
    } else {
      this.negativeLength(size);
    }
    return length - left;
  }

  private negativeLength(code: number): void {
    switch (code) {
      case -1: this.out += ' null'; break;
      case -2: throw new Truncated();
      case -3: this.out += ' length too large'; break;
      case -4: this.out += ' length negative and not -1'; break;
      default: this.out += ' invalid'; break;
    }
  }

  private array(at: number, length: number): number {
    let cursor = at + 1;
    let left = length - 1;
    const parsed = this.lengthOf(cursor, left);
    left -= parsed.consumed;
    cursor = parsed.end;
    const count = parsed.value;
    if (count > 0) {
      for (let i = 0; i < count; i++) {
        const consumed = this.parse(cursor, left);
        cursor += consumed;
        left -= consumed;
      }
    } else if (count === 0) {
      this.out += ' empty';
    } else {
      this.negativeLength(count);
    }
    return length - left;
  }

  private inline(at: number, length: number): number {
    let cursor = at;
    let left = length;
    const skipped = this.consumeCrOrLf(cursor, left);
    cursor = skipped.at;
    left = skipped.length;
    const found = this.findCrOrLf(cursor, left);
    const size = found.at - cursor;
    this.segment(cursor, size);
    const after = this.consumeCrOrLf(found.at, found.length);
    return length - after.length;
  }

  parse(at: number, length: number): number {
    this.lcheck(length, 1);
    switch (this.u8(at)) {
      case 0x2b:
      case 0x3a:
      case 0x2d: return this.line(at, length);
      case 0x24: return this.bulkString(at, length);
      case 0x2a: return this.array(at, length);
      default: return this.inline(at, length);
    }
  }

  print(length: number): void {
    this.out += ': RESP';
    let cursor = 0;
    let left = length;
    while (left > 0) {
      const consumed = this.parse(cursor, left);
      cursor += consumed;
      left -= consumed;
    }
  }
}

export function respText(bytes: readonly number[], length: number): string {
  const printer = new Printer(bytes);
  try {
    printer.print(length);
  } catch (error) {
    if (error instanceof Truncated) return printer.out + TRUNCATED;
    throw error;
  }
  return printer.out;
}
