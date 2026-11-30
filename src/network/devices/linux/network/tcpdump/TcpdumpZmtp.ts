import { hexAndAsciiLines } from './TcpdumpHex';

export class ZmtpTruncated extends Error {}

const TRUNCATED = ' [|zmtp1]';
const VERBOSE_BYTES = 128;
const EIGHT_BYTE_LENGTH_MARKER = 0xff;
const NO_FRAME_OFFSET = 0xffff;
const MODULUS = 1n << 64n;

type Emit = (text: string) => void;

function hex2(value: number): string {
  return value.toString(16).padStart(2, '0');
}

function hex4(value: number): string {
  return value.toString(16).padStart(4, '0');
}

class Cursor {
  constructor(private readonly bytes: readonly number[], private readonly emit: Emit, private readonly verbose: number) {}

  private u8(at: number): number {
    if (at < 0 || at >= this.bytes.length) throw new ZmtpTruncated();
    return this.bytes[at];
  }

  private check(at: number, length: bigint | number): void {
    if (BigInt(at) + BigInt(length) > BigInt(this.bytes.length)) throw new ZmtpTruncated();
  }

  frame(start: number, end: number): number {
    this.emit('\n\t');
    let headerLength: number;
    let declared: bigint;
    if (this.u8(start) !== EIGHT_BYTE_LENGTH_MARKER) {
      headerLength = 1;
      declared = BigInt(this.u8(start));
      this.emit(` frame flags+body  (8-bit) length ${declared}`);
    } else {
      headerLength = 1 + 8;
      this.emit(' frame flags+body (64-bit) length');
      this.check(start, headerLength);
      declared = 0n;
      for (let i = 1; i <= 8; i++) declared = (declared << 8n) | BigInt(this.bytes[start + i]);
      this.emit(` ${declared}`);
    }
    if (declared === 0n) return start + headerLength;
    this.check(start, headerLength + 1);
    const flags = this.bytes[start + headerLength];
    const captured = (BigInt(end) - BigInt(start) - BigInt(headerLength) + MODULUS) % MODULUS;
    if (declared > captured) this.emit(` (${captured} captured)`);
    this.emit(`, flags 0x${hex2(flags)}`);
    if (this.verbose) {
      let printed = captured < declared ? captured : declared;
      const names = [0x80, 0x40, 0x20, 0x10, 0x08, 0x04, 0x02].map((bit) => (flags & bit ? 'MBZ' : '-'));
      this.emit(` (${[...names, flags & 0x01 ? 'MORE' : '-'].join('|')})`);
      if (this.verbose === 1 && printed > BigInt(VERBOSE_BYTES + 1)) printed = BigInt(VERBOSE_BYTES + 1);
      if (printed > 1n) {
        const count = Number(printed - 1n);
        this.emit(`, first ${count} byte(s) of body:`);
        this.emit(hexAndAsciiLines(this.bytes.slice(start + headerLength + 1, start + headerLength + 1 + count), '\n\t '));
      }
    }
    const body = start + headerLength;
    this.check(body, declared);
    return body + Number(declared);
  }

  intermediatePart(start: number, length: number): number {
    const frameOffsetField = (this.u8(start) << 8) | this.u8(start + 1);
    this.emit(`\n\t frame offset 0x${hex4(frameOffsetField)}`);
    const at = start + 2;
    const remaining = Math.max(0, this.bytes.length - at);
    let frameOffset = frameOffsetField;
    if (frameOffset === NO_FRAME_OFFSET) {
      frameOffset = (length - 2) >>> 0;
    } else if (2 + frameOffset > length) {
      this.emit(' (exceeds datagram declared length)');
      throw new ZmtpTruncated();
    }
    if (frameOffset) {
      this.emit(`\n\t frame intermediate part, ${frameOffset} bytes`);
      if (frameOffset > remaining) this.emit(` (${remaining} captured)`);
      if (this.verbose) {
        let printed = Math.min(frameOffset, remaining);
        if (this.verbose === 1) printed = Math.min(VERBOSE_BYTES, printed);
        if (printed > 1) {
          this.emit(`, first ${printed} byte(s):`);
          this.emit(hexAndAsciiLines(this.bytes.slice(at, at + printed), '\n\t '));
        }
      }
    }
    return at + frameOffset;
  }
}

export function zmtp1Frames(bytes: readonly number[], start: number, length: number, verbose: number, emit: Emit): void {
  const cursor = new Cursor(bytes, emit, verbose);
  const end = Math.min(bytes.length, start + length);
  let at = start;
  while (at < end) at = cursor.frame(at, end);
}

export function zmtp1Datagram(bytes: readonly number[], start: number, length: number, verbose: number, emit: Emit): void {
  const cursor = new Cursor(bytes, emit, verbose);
  const end = Math.min(bytes.length, start + length);
  let at = cursor.intermediatePart(start, length);
  while (at < end) at = cursor.frame(at, end);
}

export function zmtp1Text(bytes: readonly number[], length: number, verbose: number): string {
  let out = ': ZMTP/1.0';
  try {
    zmtp1Frames(bytes, 0, length, verbose, (text) => {
      out += text;
    });
  } catch (error) {
    if (error instanceof ZmtpTruncated) return out + TRUNCATED;
    throw error;
  }
  return out;
}

export const ZMTP_TRUNCATED = TRUNCATED;
