import { concatBytes } from '@/crypto/encoding';
import { InputExhausted, Inflater, ZlibError } from '@/network/compression/deflate/DeflateDecoder';
import { deflateSegment } from '@/network/compression/deflate/DeflateEncoder';

export { Inflater, ZlibError };

const ADLER_MODULUS = 65521;
const BYTES_BEFORE_ADLER_OVERFLOWS = 5552;

export function adler32(bytes: Uint8Array, seed = 1): number {
  let a = seed & 0xffff;
  let b = seed >>> 16;
  for (let index = 0; index < bytes.length;) {
    const pause = Math.min(bytes.length, index + BYTES_BEFORE_ADLER_OVERFLOWS);
    for (; index < pause; index++) {
      a += bytes[index];
      b += a;
    }
    a %= ADLER_MODULUS;
    b %= ADLER_MODULUS;
  }
  return ((b << 16) | a) >>> 0;
}

const CRC_TABLE: Int32Array = (() => {
  const table = new Int32Array(256);
  for (let index = 0; index < 256; index++) {
    let value = index;
    for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    table[index] = value;
  }
  return table;
})();

export function crc32(bytes: Uint8Array, seed = 0): number {
  let value = ~seed;
  for (let index = 0; index < bytes.length; index++) value = CRC_TABLE[(value ^ bytes[index]) & 0xff] ^ (value >>> 8);
  return ~value >>> 0;
}

const GZIP_PENDING_FLUSH_BYTES = 16384;

export interface GzipOrigin {
  readonly name: string;
  readonly mtimeMs: number;
}

export class GzipStreamWriter {
  private headerWritten = false;
  private readonly pending: Uint8Array[] = [];
  private pendingBytes = 0;
  private checksum = 0;
  private total = 0;

  constructor(private readonly level: number, private readonly origin: GzipOrigin | null = null) {}

  private header(): number[] {
    const flags = this.level === 9 ? 2 : this.level === 1 ? 4 : 0;
    if (this.origin === null) return [0x1f, 0x8b, 0x08, 0x00, 0, 0, 0, 0, flags, 0x03];
    const seconds = Math.max(0, Math.floor(this.origin.mtimeMs / 1000)) >>> 0;
    const name = Array.from(new TextEncoder().encode(this.origin.name));
    return [
      0x1f, 0x8b, 0x08, 0x08,
      seconds & 0xff, (seconds >>> 8) & 0xff, (seconds >>> 16) & 0xff, (seconds >>> 24) & 0xff,
      flags, 0x03, ...name, 0,
    ];
  }

  private emit(final: boolean, sync: boolean): Uint8Array {
    const out: Uint8Array[] = [];
    if (!this.headerWritten) {
      out.push(Uint8Array.from(this.header()));
      this.headerWritten = true;
    }
    const data = concatBytes(this.pending);
    this.pending.length = 0;
    this.pendingBytes = 0;
    if (data.length > 0 || final || sync) out.push(deflateSegment(data, this.level, final, sync));
    if (final) out.push(Uint8Array.from([this.checksum, this.total].flatMap((word) => [0, 8, 16, 24].map((shift) => (word >>> shift) & 0xff))));
    return concatBytes(out);
  }

  write(data: Uint8Array, flush: boolean): Uint8Array {
    this.checksum = crc32(data, this.checksum);
    this.total = (this.total + data.length) >>> 0;
    if (data.length > 0) {
      this.pending.push(data);
      this.pendingBytes += data.length;
    }
    if (flush || this.pendingBytes >= GZIP_PENDING_FLUSH_BYTES) return this.emit(false, true);
    if (!this.headerWritten) {
      this.headerWritten = true;
      return Uint8Array.from(this.header());
    }
    return new Uint8Array(0);
  }

  finish(): Uint8Array {
    if (!this.headerWritten && this.total === 0) return new Uint8Array(0);
    return this.emit(true, false);
  }
}

export function gzipCompress(data: Uint8Array, level: number, origin: GzipOrigin | null = null): Uint8Array {
  const writer = new GzipStreamWriter(Math.max(1, Math.min(9, level)), origin);
  const parts: Uint8Array[] = [];
  let offset = 0;
  do {
    parts.push(writer.write(data.subarray(offset, offset + GZIP_PENDING_FLUSH_BYTES), false));
    offset += GZIP_PENDING_FLUSH_BYTES;
  } while (offset < data.length);
  parts.push(writer.finish());
  return concatBytes(parts);
}

function zlibHeader(level: number): [number, number] {
  let flevel = 3;
  if (level < 2) flevel = 0;
  else if (level < 6) flevel = 1;
  else if (level === 6) flevel = 2;
  const cmf = 0x78;
  let flg = flevel << 6;
  const remainder = ((cmf << 8) + flg) % 31;
  if (remainder !== 0) flg += 31 - remainder;
  return [cmf, flg];
}

export function zlibCompress(data: Uint8Array, level: number): Uint8Array {
  const clamped = Math.max(0, Math.min(9, level));
  const body = deflateSegment(data, clamped, true, false);
  const [cmf, flg] = zlibHeader(clamped);
  const checksum = adler32(data);
  const output = new Uint8Array(2 + body.length + 4);
  output[0] = cmf;
  output[1] = flg;
  output.set(body, 2);
  const tail = 2 + body.length;
  output[tail] = checksum >>> 24;
  output[tail + 1] = (checksum >>> 16) & 0xff;
  output[tail + 2] = (checksum >>> 8) & 0xff;
  output[tail + 3] = checksum & 0xff;
  return output;
}

function inflateRaw(data: Uint8Array, start: number, maxOutput: number): { output: Uint8Array; offset: number; complete: boolean } {
  const inflater = new Inflater(maxOutput);
  const output = inflater.write(data.subarray(start));
  return { output, offset: start + inflater.consumedBytes, complete: inflater.finished };
}

function checkZlibHeader(method: number, flags: number): void {
  if ((method & 0x0f) !== 8 || (method >> 4) + 8 > 15 || ((method << 8) | flags) % 31 !== 0) throw new ZlibError('invalid zlib header');
  if ((flags & 0x20) !== 0) throw new ZlibError('preset dictionary not supported');
}

export function deflateRawDecompress(data: Uint8Array, maxOutput = Number.MAX_SAFE_INTEGER): Uint8Array {
  const inflated = inflateRaw(data, 0, maxOutput);
  if (!inflated.complete) throw new InputExhausted();
  return inflated.output;
}

export function zlibDecompress(data: Uint8Array, maxOutput = Number.MAX_SAFE_INTEGER): Uint8Array {
  if (data.length < 6) throw new ZlibError('zlib stream too short');
  checkZlibHeader(data[0], data[1]);
  const inflated = inflateRaw(data, 2, maxOutput);
  if (!inflated.complete) throw new InputExhausted();
  const result = inflated.output;
  const trailerAt = inflated.offset;
  if (trailerAt + 4 > data.length) throw new ZlibError('missing adler32 trailer');
  const expected = ((data[trailerAt] << 24) | (data[trailerAt + 1] << 16) | (data[trailerAt + 2] << 8) | data[trailerAt + 3]) >>> 0;
  if (adler32(result) !== expected) throw new ZlibError('adler32 mismatch');
  return result;
}

export const Z_NEED_DICT = 2;
export const Z_DATA_ERROR = -3;
export const Z_BUF_ERROR = -5;

export function zlibErrorCode(error: ZlibError): number {
  if (error.message === 'preset dictionary not supported') return Z_NEED_DICT;
  if (error.message.includes('exceeds limit')) return Z_BUF_ERROR;
  return Z_DATA_ERROR;
}

export interface ZlibInflateResult {
  readonly output: Uint8Array;
  readonly ended: boolean;
  readonly trailingBytes: number;
}

export class ZlibInflateStream {
  private stage: 'header' | 'body' | 'trailer' | 'done' = 'header';
  private readonly head: number[] = [];
  private readonly tail: number[] = [];
  private readonly inflater = new Inflater();
  private checksum = 1;

  get ended(): boolean {
    return this.stage === 'done';
  }

  write(chunk: Uint8Array): ZlibInflateResult {
    const produced: Uint8Array[] = [];
    try {
      return this.consume(chunk, produced);
    } catch (error) {
      if (error instanceof ZlibError) error.partial = concatBytes([...produced, error.partial ?? new Uint8Array(0)]);
      throw error;
    }
  }

  private consume(chunk: Uint8Array, produced: Uint8Array[]): ZlibInflateResult {
    let output: Uint8Array = new Uint8Array(0);
    let unread = chunk;
    if (this.stage === 'header') {
      let taken = 0;
      while (this.head.length < 2 && taken < unread.length) this.head.push(unread[taken++]);
      unread = unread.subarray(taken);
      if (this.head.length === 2) {
        checkZlibHeader(this.head[0], this.head[1]);
        this.stage = 'body';
      }
    }
    if (this.stage === 'body' && unread.length > 0) {
      output = this.inflater.write(unread);
      produced.push(output);
      this.checksum = adler32(output, this.checksum);
      unread = new Uint8Array(0);
      if (this.inflater.finished) {
        this.stage = 'trailer';
        unread = this.inflater.takeUnread();
      }
    }
    if (this.stage === 'trailer') {
      let taken = 0;
      while (this.tail.length < 4 && taken < unread.length) this.tail.push(unread[taken++]);
      unread = unread.subarray(taken);
      if (this.tail.length === 4) {
        const expected = ((this.tail[0] << 24) | (this.tail[1] << 16) | (this.tail[2] << 8) | this.tail[3]) >>> 0;
        if (expected !== this.checksum) throw new ZlibError('adler32 mismatch');
        this.stage = 'done';
      }
    }
    return { output, ended: this.stage === 'done', trailingBytes: this.stage === 'done' ? unread.length : 0 };
  }
}

export function isGzip(data: Uint8Array): boolean {
  return data.length >= 18 && data[0] === 0x1f && data[1] === 0x8b && data[2] === 0x08;
}

function afterZeroTerminated(data: Uint8Array, start: number): number {
  let cursor = start;
  while (cursor < data.length && data[cursor] !== 0) cursor++;
  return cursor + 1;
}

export interface GzipDecoded {
  readonly output: Uint8Array;
  readonly complete: boolean;
}

export function gzipDecompressTolerant(data: Uint8Array, maxOutput = Number.MAX_SAFE_INTEGER): GzipDecoded {
  const parts: Uint8Array[] = [];
  let position = 0;
  while (position < data.length) {
    if (data.length - position < 18 || data[position] !== 0x1f || data[position + 1] !== 0x8b || data[position + 2] !== 0x08) {
      throw new ZlibError('not in gzip format');
    }
    const flags = data[position + 3];
    let cursor = position + 10;
    if (flags & 0x04) cursor += 2 + (data[cursor] | (data[cursor + 1] << 8));
    if (flags & 0x08) cursor = afterZeroTerminated(data, cursor);
    if (flags & 0x10) cursor = afterZeroTerminated(data, cursor);
    if (flags & 0x02) cursor += 2;
    const inflated = inflateRaw(data, cursor, maxOutput);
    const member = inflated.output;
    if (!inflated.complete) {
      parts.push(member);
      return { output: concatBytes(parts), complete: false };
    }
    const trailer = inflated.offset;
    if (trailer + 8 > data.length) {
      parts.push(member);
      return { output: concatBytes(parts), complete: false };
    }
    const expected = (data[trailer] | (data[trailer + 1] << 8) | (data[trailer + 2] << 16) | (data[trailer + 3] << 24)) >>> 0;
    if (crc32(member) !== expected) throw new ZlibError('crc error');
    parts.push(member);
    position = trailer + 8;
  }
  return { output: concatBytes(parts), complete: true };
}

export function gzipDecompress(data: Uint8Array, maxOutput = Number.MAX_SAFE_INTEGER): Uint8Array {
  const decoded = gzipDecompressTolerant(data, maxOutput);
  if (!decoded.complete) throw new ZlibError('unexpected end of file');
  return decoded.output;
}
