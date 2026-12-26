import { bytesToBase64, concatBytes } from '@/crypto/encoding';

const BLOCK = 1024;
const LINE = 64;
const NEWLINE = 0x0a;
const PADDING = 0x3d;

const END_OF_LINE = 0xf0;
const CARRIAGE_RETURN = 0xf1;
const END_OF_DATA = 0xf2;
const BLANK = 0xe0;
const INVALID = 0xff;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

const VALUES: Uint8Array = (() => {
  const values = new Uint8Array(256).fill(INVALID);
  for (let i = 0; i < ALPHABET.length; i++) values[ALPHABET.charCodeAt(i)] = i;
  values[0x09] = BLANK;
  values[0x20] = BLANK;
  values[NEWLINE] = END_OF_LINE;
  values[0x0d] = CARRIAGE_RETURN;
  values[0x2d] = END_OF_DATA;
  values[PADDING] = 0;
  return values;
})();

const isDigit = (value: number): boolean => (value | 0x13) !== 0xf3;

function decodeBlock(text: Uint8Array): Uint8Array | null {
  let start = 0;
  let end = text.length;
  while (end > start && VALUES[text[start]] === BLANK) start++;
  while (end - start > 3 && !isDigit(VALUES[text[end - 1]])) end--;
  if ((end - start) % 4 !== 0) return null;
  const out = new Uint8Array(((end - start) / 4) * 3);
  for (let i = start, at = 0; i < end; i += 4, at += 3) {
    const [a, b, c, d] = [VALUES[text[i]], VALUES[text[i + 1]], VALUES[text[i + 2]], VALUES[text[i + 3]]];
    if (((a | b | c | d) & 0x80) !== 0) return null;
    const word = (a << 18) | (b << 12) | (c << 6) | d;
    out[at] = word >> 16;
    out[at + 1] = word >> 8;
    out[at + 2] = word;
  }
  return out;
}

interface Update { readonly status: -1 | 0 | 1; readonly output: Uint8Array }

class LineDecoder {
  private held: number[] = [];

  update(input: Uint8Array): Update {
    const parts: Uint8Array[] = [];
    let padding = this.held.at(-1) === PADDING ? (this.held.at(-2) === PADDING ? 2 : 1) : 0;
    let ended = false;
    const answer = (status: Update['status']): Update => ({ status, output: concatBytes(parts) });
    const flush = (): boolean => {
      const decoded = decodeBlock(Uint8Array.from(this.held));
      this.held = [];
      if (decoded === null || padding > decoded.length) return false;
      parts.push(decoded.subarray(0, decoded.length - padding));
      return true;
    };
    if (input.length === 0) return answer(0);
    for (const character of input) {
      const value = VALUES[character];
      if (value === INVALID) return answer(-1);
      if (character === PADDING) padding++;
      else if (padding > 0 && isDigit(value)) return answer(-1);
      if (padding > 2) return answer(-1);
      if (value === END_OF_DATA) { ended = true; break; }
      if (isDigit(value)) this.held.push(character);
      if (this.held.length === LINE && !flush()) return answer(-1);
    }
    if (this.held.length > 0) {
      if (this.held.length % 4 === 0) { if (!flush()) return answer(-1); } else if (ended) return answer(-1);
    }
    return answer(ended || (this.held.length === 0 && padding > 0) ? 0 : 1);
  }
}

class FilteredReader {
  private readonly buffer = new Uint8Array(BLOCK);

  private held = 0;

  private position = 0;

  constructor(private readonly data: Uint8Array) {}

  fill(): boolean {
    const read = this.data.subarray(this.position, this.position + BLOCK - this.held);
    this.buffer.set(read, this.held);
    this.position += read.length;
    this.held += read.length;
    return read.length > 0;
  }

  get window(): Uint8Array { return this.buffer.slice(0, this.held); }

  keep(rest: Uint8Array): void {
    this.buffer.set(rest, 0);
    this.held = rest.length;
  }
}

function dataStart(window: Uint8Array, skipping: boolean): { readonly at: number; readonly lineStart: number; readonly found: boolean } {
  let lineStart = 0;
  let skip = skipping;
  for (let i = 0; i < window.length; i++) {
    if (window[i] !== NEWLINE) continue;
    if (!skip) {
      const { status, output } = new LineDecoder().update(window.subarray(lineStart, i + 1));
      if (status > 0 || output.length > 0) return { at: lineStart, lineStart, found: true };
    }
    skip = false;
    lineStart = i + 1;
  }
  return { at: window.length, lineStart, found: false };
}

function decodeLines(data: Uint8Array): Uint8Array {
  const reader = new FilteredReader(data);
  const decoder = new LineDecoder();
  const parts: Uint8Array[] = [];
  let started = false;
  let skipping = false;
  let more = true;
  while (more) {
    if (!reader.fill()) {
      more = false;
      if (reader.window.length === 0) break;
    }
    let window = reader.window;
    if (!started) {
      const { at, lineStart, found } = dataStart(window, skipping);
      if (lineStart > 0) skipping = false;
      if (!found) {
        if (lineStart === 0 && window.length === BLOCK) { skipping = true; reader.keep(new Uint8Array(0)); } else if (lineStart > 0 && lineStart < window.length) reader.keep(window.slice(lineStart));
        continue;
      }
      started = true;
      window = window.slice(at);
    } else if (window.length < BLOCK && more) continue;
    reader.keep(new Uint8Array(0));
    const { status, output } = decoder.update(window);
    more = status > 0;
    if (status >= 0) parts.push(output);
  }
  return concatBytes(parts);
}

function decodeSingleLine(data: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [];
  for (let from = 0; from < data.length; from += BLOCK) {
    const chunk = data.subarray(from, from + BLOCK);
    const whole = chunk.subarray(0, chunk.length - (chunk.length % 4));
    const decoded = decodeBlock(whole);
    if (decoded === null) break;
    const padding = whole.at(-1) !== PADDING ? 0 : whole.at(-2) === PADDING ? 2 : 1;
    if (decoded.length - padding <= 0) break;
    parts.push(decoded.subarray(0, decoded.length - padding));
  }
  return concatBytes(parts);
}

export function decodeBase64Filter(data: Uint8Array, singleLine: boolean): Uint8Array {
  return singleLine ? decodeSingleLine(data) : decodeLines(data);
}

export function encodeBase64Filter(data: Uint8Array, singleLine: boolean): string {
  const encoded = bytesToBase64(data);
  return singleLine ? encoded : (encoded.match(/.{1,64}/g) ?? []).map((line) => `${line}\n`).join('');
}
