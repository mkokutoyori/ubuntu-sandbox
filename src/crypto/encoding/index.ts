/**
 * Byte / encoding primitives shared by every hash and MAC implementation.
 *
 * All hashes operate on `Uint8Array` so they stay free of any string-encoding
 * assumptions. These helpers convert between the representations the simulator
 * actually deals with: UTF-8 text, hex digests, and base64 (SSH fingerprints).
 *
 * Environment-agnostic: works the same under the browser and the node test
 * runner (uses the Web `TextEncoder`/`TextDecoder`, available in both).
 */

const HEX_ALPHABET = '0123456789abcdef';
const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

const codesOf = (text: string): readonly number[] => Array.from(text, (character) => character.charCodeAt(0));
const HEX_CODES = codesOf(HEX_ALPHABET);
const BASE64_CODES = codesOf(BASE64_ALPHABET);
const PADDING_CODE = '='.charCodeAt(0);
const NOT_BASE64 = -1;
const BASE64_VALUES = Int8Array.from({ length: 128 }, (_, code) => BASE64_CODES.indexOf(code));
const HEX_PIECE = 2_048;
const BASE64_PIECE = 3_072;
const BASE64_GROUP = 4;

type NativeBase64Reader = Uint8ArrayConstructor & { fromBase64?(text: string): Uint8Array };
type NativeBase64Writer = Uint8Array & { toBase64?(): string };

function natively(decode: () => Uint8Array | undefined, length: number): Uint8Array | null {
  try {
    const bytes = decode();
    return bytes?.length === length ? bytes : null;
  } catch {
    return null;
  }
}

function base64Value(b64: string, at: number): number {
  const code = b64.charCodeAt(at);
  return code < BASE64_VALUES.length ? BASE64_VALUES[code] : NOT_BASE64;
}

function asciiInPieces(length: number, piece: number, codesBetween: (from: number, to: number) => number[]): string {
  if (length <= piece) return String.fromCharCode.apply(null, codesBetween(0, length));
  const parts: string[] = [];
  for (let from = 0; from < length; from += piece) parts.push(String.fromCharCode.apply(null, codesBetween(from, Math.min(from + piece, length))));
  return parts.join('');
}

const SHORT_TEXT = 64;
const BEYOND_ASCII = /[\u0080-\uffff]/;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();
const strictDecoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const LONE_SURROGATE = /\p{Surrogate}/u;

/** Encode a JavaScript string into its UTF-8 byte sequence. */
export function utf8ToBytes(text: string): Uint8Array {
  if (text.length <= SHORT_TEXT) {
    const bytes = new Uint8Array(text.length);
    let index = 0;
    while (index < text.length) {
      const unit = text.charCodeAt(index);
      if (unit >= 0x80) break;
      bytes[index++] = unit;
    }
    if (index === text.length) return bytes;
  }
  return textEncoder.encode(text);
}

/** Decode a UTF-8 byte sequence back into a JavaScript string. */
export function bytesToUtf8(bytes: Uint8Array): string {
  return textDecoder.decode(bytes);
}

const ESCAPE_BASE = 0xdc00;

const CODE_UNIT_CHUNK = 0x2000;

function stringOfCodeUnits(units: Uint16Array): string {
  const parts: string[] = [];
  for (let offset = 0; offset < units.length; offset += CODE_UNIT_CHUNK) {
    parts.push(String.fromCharCode.apply(null, units.subarray(offset, offset + CODE_UNIT_CHUNK) as unknown as number[]));
  }
  return parts.join('');
}

function wellFormedText(bytes: Uint8Array): string | null {
  try {
    return strictDecoder.decode(bytes);
  } catch {
    return null;
  }
}

export function bytesToFileText(bytes: Uint8Array): string {
  return (bytes.length > SHORT_TEXT ? wellFormedText(bytes) : null) ?? fileTextWithEscapes(bytes);
}

function fileTextWithEscapes(bytes: Uint8Array): string {
  const units = new Uint16Array(bytes.length);
  let written = 0;
  let i = 0;
  while (i < bytes.length) {
    const lead = bytes[i];
    if (lead < 0x80) { units[written++] = lead; i++; continue; }
    let length = 0;
    let minimum = 0;
    let codePoint = 0;
    if (lead >= 0xc2 && lead <= 0xdf) { length = 2; minimum = 0x80; codePoint = lead & 0x1f; }
    else if (lead >= 0xe0 && lead <= 0xef) { length = 3; minimum = 0x800; codePoint = lead & 0x0f; }
    else if (lead >= 0xf0 && lead <= 0xf4) { length = 4; minimum = 0x10000; codePoint = lead & 0x07; }
    let valid = length > 0 && i + length <= bytes.length;
    for (let k = 1; valid && k < length; k++) {
      const next = bytes[i + k];
      if ((next & 0xc0) !== 0x80) valid = false;
      else codePoint = (codePoint << 6) | (next & 0x3f);
    }
    if (valid && (codePoint < minimum || codePoint > 0x10ffff || (codePoint >= 0xd800 && codePoint <= 0xdfff))) valid = false;
    if (!valid) { units[written++] = ESCAPE_BASE + lead; i++; continue; }
    if (codePoint >= 0x10000) {
      units[written++] = 0xd800 + ((codePoint - 0x10000) >> 10);
      units[written++] = 0xdc00 + ((codePoint - 0x10000) & 0x3ff);
    } else {
      units[written++] = codePoint;
    }
    i += length;
  }
  return stringOfCodeUnits(units.subarray(0, written));
}

export function fileTextToBytes(text: string): Uint8Array {
  if (text.length > SHORT_TEXT && !LONE_SURROGATE.test(text)) return textEncoder.encode(text);
  const out = new Uint8Array(fileTextByteLength(text));
  let at = 0;
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    if (unit < 0x80) { out[at++] = unit; continue; }
    if (isByteEscape(unit)) { out[at++] = unit - ESCAPE_BASE; continue; }
    let codePoint = unit;
    if (unit >= 0xd800 && unit <= 0xdbff && i + 1 < text.length) {
      const low = text.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) { codePoint = 0x10000 + ((unit - 0xd800) << 10) + (low - 0xdc00); i++; }
    }
    if (codePoint >= 0xd800 && codePoint <= 0xdfff) codePoint = 0xfffd;
    if (codePoint < 0x800) {
      out[at++] = 0xc0 | (codePoint >> 6);
    } else {
      if (codePoint < 0x10000) {
        out[at++] = 0xe0 | (codePoint >> 12);
      } else {
        out[at++] = 0xf0 | (codePoint >> 18);
        out[at++] = 0x80 | ((codePoint >> 12) & 0x3f);
      }
      out[at++] = 0x80 | ((codePoint >> 6) & 0x3f);
    }
    out[at++] = 0x80 | (codePoint & 0x3f);
  }
  return out;
}

const MAX_UTF8_CONTINUATIONS = 3;

function isByteEscape(unit: number): boolean {
  return unit >= ESCAPE_BASE + 0x80 && unit <= ESCAPE_BASE + 0xff;
}

export function joinFileText(head: string, tail: string): string {
  if (head === '' || tail === '' || !isByteEscape(tail.charCodeAt(0))) return head + tail;
  let start = head.length;
  while (start > 0 && head.length - start < MAX_UTF8_CONTINUATIONS && isByteEscape(head.charCodeAt(start - 1))) start--;
  if (start === head.length) return head + tail;
  let end = 0;
  while (end < tail.length && end < MAX_UTF8_CONTINUATIONS && isByteEscape(tail.charCodeAt(end))) end++;
  return head.slice(0, start) + bytesToFileText(fileTextToBytes(head.slice(start) + tail.slice(0, end))) + tail.slice(end);
}

export function fileTextByteLength(text: string): number {
  if (!BEYOND_ASCII.test(text)) return text.length;
  let length = 0;
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    if (unit < 0x80 || (unit >= ESCAPE_BASE + 0x80 && unit <= ESCAPE_BASE + 0xff)) { length += 1; continue; }
    if (unit >= 0xd800 && unit <= 0xdbff && i + 1 < text.length) {
      const low = text.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) { length += 4; i++; continue; }
    }
    length += unit < 0x800 ? 2 : 3;
  }
  return length;
}

export function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  const joined = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let at = 0;
  for (const part of parts) { joined.set(part, at); at += part.length; }
  return joined;
}

const BINARY_STRING_CHUNK = 0x2000;

export function utf8ByteLength(text: string): number {
  if (!BEYOND_ASCII.test(text)) return text.length;
  let length = 0;
  for (let index = 0; index < text.length; index++) {
    const unit = text.charCodeAt(index);
    if (unit < 0x80) length += 1;
    else if (unit < 0x800) length += 2;
    else if (unit >= 0xd800 && unit < 0xdc00 && (text.charCodeAt(index + 1) & 0xfc00) === 0xdc00) {
      length += 4;
      index++;
    } else length += 3;
  }
  return length;
}

export function bytesToBinaryString(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += BINARY_STRING_CHUNK) {
    parts.push(String.fromCharCode(...bytes.subarray(offset, offset + BINARY_STRING_CHUNK)));
  }
  return parts.join('');
}

export function binaryStringToBytes(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i) & 0xff;
  return bytes;
}

export function wireStringOfFileText(fileText: string): string {
  return bytesToBinaryString(fileTextToBytes(fileText));
}

export function fileTextOfWireString(wireString: string): string {
  return bytesToFileText(binaryStringToBytes(wireString));
}

/** Render bytes as a lowercase, zero-padded hexadecimal string. */
export function bytesToHex(bytes: Uint8Array): string {
  return asciiInPieces(bytes.length, HEX_PIECE, (from, to) => {
    const codes = new Array<number>((to - from) * 2);
    for (let i = from, at = 0; i < to; i++) {
      codes[at++] = HEX_CODES[bytes[i] >> 4];
      codes[at++] = HEX_CODES[bytes[i] & 0x0f];
    }
    return codes;
  });
}

/**
 * Parse a hexadecimal string into bytes. Accepts upper or lower case.
 *
 * @throws if the length is odd or a non-hex character is present — failing
 *         fast keeps a corrupt digest from silently becoming garbage bytes.
 */
export function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0) {
    throw new Error(`hexToBytes: odd-length hex string (length ${hex.length})`);
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    const byte = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    if (Number.isNaN(byte)) {
      throw new Error(`hexToBytes: invalid hex at offset ${i * 2}`);
    }
    out[i] = byte;
  }
  return out;
}

/**
 * Decode an RFC 4648 base64 string into bytes. Trailing `=` padding is
 * optional. Throws on any character outside the standard alphabet so a
 * corrupt token fails fast rather than decoding to silent garbage.
 */
export function base64ToBytes(b64: string): Uint8Array {
  const length = unpaddedLength(b64);
  const isWhole = length % BASE64_GROUP !== 1;
  return (isWhole ? natively(() => (Uint8Array as NativeBase64Reader).fromBase64?.(b64), Math.floor((length * 3) / BASE64_GROUP)) : null) ?? decodedBase64(b64);
}

function unpaddedLength(b64: string): number {
  let length = b64.length;
  while (length > 0 && b64.charCodeAt(length - 1) === PADDING_CODE) length--;
  return length;
}

function decodedBase64(b64: string): Uint8Array {
  const length = unpaddedLength(b64);
  const out = new Uint8Array(Math.floor((length * 3) / 4));
  let written = 0;
  let buffer = 0;
  let bits = 0;
  let i = 0;
  for (; i + 4 <= length; i += 4) {
    const group = (base64Value(b64, i) << 18) | (base64Value(b64, i + 1) << 12) | (base64Value(b64, i + 2) << 6) | base64Value(b64, i + 3);
    if (group < 0) break;
    out[written++] = group >> 16;
    out[written++] = group >> 8;
    out[written++] = group;
  }
  for (; i < length; i++) {
    const value = base64Value(b64, i);
    if (value === NOT_BASE64) {
      throw new Error(`base64ToBytes: invalid base64 character "${b64[i]}"`);
    }
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[written++] = buffer >> bits;
    }
  }
  return out;
}

/** Standard RFC 4648 base64 encoding (with `=` padding). */
export function bytesToBase64(bytes: Uint8Array): string {
  return (bytes as NativeBase64Writer).toBase64?.() ?? encodedBase64(bytes);
}

function encodedBase64(bytes: Uint8Array): string {
  return asciiInPieces(bytes.length, BASE64_PIECE, (from, to) => {
    const codes = new Array<number>(Math.ceil((to - from) / 3) * 4);
    for (let i = from, at = 0; i < to; i += 3) {
      const b1 = bytes[i];
      const b2 = bytes[i + 1];
      const b3 = bytes[i + 2];
      const hasB2 = i + 1 < bytes.length;
      const hasB3 = i + 2 < bytes.length;
      codes[at++] = BASE64_CODES[b1 >> 2];
      codes[at++] = BASE64_CODES[((b1 & 0x03) << 4) | (hasB2 ? b2 >> 4 : 0)];
      codes[at++] = hasB2 ? BASE64_CODES[((b2 & 0x0f) << 2) | (hasB3 ? b3 >> 6 : 0)] : PADDING_CODE;
      codes[at++] = hasB3 ? BASE64_CODES[b3 & 0x3f] : PADDING_CODE;
    }
    return codes;
  });
}

export function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index++) difference |= a[index] ^ b[index];
  return difference === 0;
}
