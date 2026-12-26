import { bytesToFileText, bytesToHex, concatBytes } from '@/crypto/encoding';
import { der, DerError, oidValue, TAG } from '@/network/pki/der/Asn1';
import { asn1TagName } from '@/network/pki/der/asn1TagNames';
import { objectLongName, type NamedObject } from '@/network/pki/der/objectIdentifiers';
import type { QueuedError } from './OpenSslErrorQueue';
import { opensslHexDump } from './OpenSslText';

export interface BerHeader {
  readonly tag: number;
  readonly tagClass: number;
  readonly constructed: boolean;
  readonly indefinite: boolean;
  readonly headerLength: number;
  readonly length: number;
}

export type BerHeaderOutcome = { readonly header: BerHeader } | { readonly problem: QueuedError };

export function asn1LibraryError(code: number, routine: string, reason: string, file: string, line: number, data?: string): QueuedError {
  return { code: 0x06800000 + code, library: 'asn1 encoding routines', routine, reason, file: `../crypto/asn1/${file}`, line, ...(data === undefined ? {} : { data }) };
}

const TOO_LONG = asn1LibraryError(0x9b, 'ASN1_get_object', 'too long', 'asn1_lib.c', 95);
const HEADER_TOO_LONG = asn1LibraryError(0x7b, 'ASN1_get_object', 'header too long', 'asn1_lib.c', 105);

const MAXIMUM_DEPTH = 128;
const HIGH_TAG = 0x1f;

export function readBerHeader(bytes: Uint8Array, offset: number, end: number): BerHeaderOutcome {
  if (offset >= end) return { problem: HEADER_TOO_LONG };
  const first = bytes[offset];
  let cursor = offset + 1;
  let tag = first & HIGH_TAG;
  if (tag === HIGH_TAG) {
    tag = 0;
    let more = true;
    while (more) {
      if (cursor >= end || tag > 0xffffff) return { problem: HEADER_TOO_LONG };
      tag = tag * 128 + (bytes[cursor] & 0x7f);
      more = (bytes[cursor++] & 0x80) !== 0;
    }
  }
  if (cursor >= end) return { problem: HEADER_TOO_LONG };
  const lengthByte = bytes[cursor++];
  const constructed = (first & 0x20) !== 0;
  const shape = { tag, tagClass: first & 0xc0, constructed };
  if (lengthByte === 0x80) {
    if (!constructed) return { problem: HEADER_TOO_LONG };
    return { header: { ...shape, indefinite: true, headerLength: cursor - offset, length: 0 } };
  }
  let length = lengthByte;
  if (lengthByte > 0x80) {
    const count = lengthByte & 0x7f;
    if (count > 6 || cursor + count > end) return { problem: HEADER_TOO_LONG };
    length = 0;
    for (let i = 0; i < count; i++) length = length * 256 + bytes[cursor++];
  }
  if (length > end - cursor) return { problem: TOO_LONG };
  return { header: { ...shape, indefinite: false, headerLength: cursor - offset, length } };
}

const SHOWN_AS_TEXT: ReadonlySet<number> = new Set([0x13, 0x14, 0x16, 0x1a, 0x12, 0x0c, 0x17, 0x18]);

function elementName(header: BerHeader): string {
  if (header.tagClass === 0xc0) return `priv [ ${header.tag} ] `;
  if (header.tagClass === 0x80) return `cont [ ${header.tag} ]`;
  if (header.tagClass === 0x40) return `appl [ ${header.tag} ]`;
  return header.tag > 30 ? `<ASN1 ${header.tag}>` : asn1TagName(header.tag);
}

export interface DumpOptions {
  readonly indented?: boolean;
  readonly dumpLimit?: number;
  readonly extraObjects?: ReadonlyMap<string, NamedObject>;
}

export interface Asn1DumpResult {
  readonly text: string;
  readonly complete: boolean;
  readonly errors: readonly QueuedError[];
}

const DUMP_INDENT = '      ';

const isPrintable = (bytes: Uint8Array): boolean => bytes.every((byte) => (byte >= 0x20 && byte <= 0x7e) || byte === 9 || byte === 10 || byte === 13);

function objectName(content: Uint8Array, extra: DumpOptions['extraObjects']): string | null {
  if (content.length === 0 || (content[content.length - 1] & 0x80) !== 0) return null;
  try {
    const dotted = oidValue({ tag: TAG.OID, content, raw: content });
    return extra?.get(dotted)?.longName ?? objectLongName(dotted);
  } catch (error) {
    if (error instanceof DerError) return null;
    throw error;
  }
}

function integerDigits(content: Uint8Array): string | null {
  if (content.length === 0) return null;
  const negative = (content[0] & 0x80) !== 0;
  let value = BigInt(`0x${bytesToHex(content)}`);
  if (negative) value = (1n << BigInt(8 * content.length)) - value;
  const hex = value.toString(16).toUpperCase();
  return `${negative ? '-' : ''}${hex.length % 2 === 1 ? '0' : ''}${hex}`;
}

function primitiveValue(tag: number, content: Uint8Array, dumpLimit: number, extra: DumpOptions['extraObjects']): string {
  const hexadecimal = (): string => bytesToHex(content).toUpperCase();
  const limited = (): string => `\n${opensslHexDump(dumpLimit < 0 ? content : content.slice(0, dumpLimit), DUMP_INDENT).map((line) => `${line}\n`).join('')}`;
  if (SHOWN_AS_TEXT.has(tag)) return `:${bytesToFileText(content)}\n`;
  if (tag === TAG.OID) {
    const name = objectName(content, extra);
    return name === null ? `:BAD OBJECT:[${hexadecimal()}]\n` : `:${name}\n`;
  }
  if (tag === TAG.BOOLEAN) {
    const shown = content.length > 0 ? `:${content[0]}` : '';
    return content.length === 1 ? `${shown}\n` : `:BAD BOOLEAN${shown}:[${hexadecimal()}]\n`;
  }
  if (tag === 0x1e) return '\n';
  if (tag === TAG.OCTET_STRING) {
    if (content.length === 0) return '\n';
    if (isPrintable(content)) return `:${bytesToFileText(content)}\n`;
    return dumpLimit === 0 ? `[HEX DUMP]:${hexadecimal()}\n` : limited();
  }
  if (tag === TAG.INTEGER || tag === TAG.ENUMERATED) {
    const digits = integerDigits(content);
    return digits === null ? `:BAD ${tag === TAG.INTEGER ? 'INTEGER' : 'ENUMERATED'}:[]\n` : `:${digits}\n`;
  }
  return content.length > 0 && dumpLimit !== 0 ? limited() : '\n';
}

export function dumpAsn1(bytes: Uint8Array, options: DumpOptions = {}): Asn1DumpResult {
  const dumpLimit = options.dumpLimit ?? 0;
  const errors: QueuedError[] = [];
  let text = '';
  const walk = (start: number, end: number, depth: number, indefinite: boolean): number | null => {
    if (depth > MAXIMUM_DEPTH) { text += 'BAD RECURSION DEPTH\n'; return null; }
    let cursor = start;
    while (cursor < end) {
      const outcome = readBerHeader(bytes, cursor, end);
      if ('problem' in outcome) {
        text += 'Error in encoding\n';
        errors.push(outcome.problem);
        return null;
      }
      const { header } = outcome;
      const shownLength = header.indefinite ? 'l=inf  ' : `l=${String(header.length).padStart(4)} `;
      const indent = options.indented === true ? ' '.repeat(depth) : '';
      text += `${String(cursor).padStart(5)}:d=${String(depth).padEnd(2)} hl=${header.headerLength} ${shownLength}${header.constructed ? 'cons' : 'prim'}: `
        + `${indent}${elementName(header).padEnd(18)}`;
      const body = cursor + header.headerLength;
      if (header.constructed) {
        text += '\n';
        const reached = walk(body, header.indefinite ? end : body + header.length, depth + 1, header.indefinite);
        if (reached === null) return null;
        cursor = reached;
        continue;
      }
      text += header.tagClass === 0 ? primitiveValue(header.tag, bytes.slice(body, body + header.length), dumpLimit, options.extraObjects) : '\n';
      cursor = body + header.length;
      if (header.tag === 0 && header.tagClass === 0 && indefinite) return cursor;
    }
    return cursor;
  };
  const complete = walk(0, bytes.length, 0, false) !== null;
  return { text, complete, errors };
}

export function normalizedBer(bytes: Uint8Array): Uint8Array {
  const convert = (start: number, end: number, indefinite: boolean): { readonly parts: Uint8Array[]; readonly next: number } => {
    const parts: Uint8Array[] = [];
    let cursor = start;
    while (cursor < end) {
      const outcome = readBerHeader(bytes, cursor, end);
      if ('problem' in outcome) throw new DerError(outcome.problem.reason);
      const { header } = outcome;
      const body = cursor + header.headerLength;
      if (indefinite && header.tag === 0 && header.tagClass === 0) return { parts, next: body };
      if (!header.constructed) {
        parts.push(bytes.slice(cursor, body + header.length));
        cursor = body + header.length;
        continue;
      }
      const inner = convert(body, header.indefinite ? end : body + header.length, header.indefinite);
      const isStringOfPieces = header.tagClass === 0 && header.tag === TAG.OCTET_STRING;
      parts.push(isStringOfPieces ? joinedOctets(inner.parts) : der.tagged(bytes[cursor], concatBytes(inner.parts)));
      cursor = inner.next;
    }
    if (indefinite) throw new DerError('missing end of contents');
    return { parts, next: cursor };
  };
  const { parts } = convert(0, bytes.length, false);
  return parts.length === 1 ? parts[0] : concatBytes(parts);
}

function joinedOctets(parts: readonly Uint8Array[]): Uint8Array {
  return der.octetString(concatBytes(parts.map((part) => {
    const outcome = readBerHeader(part, 0, part.length);
    return 'problem' in outcome ? part : part.slice(outcome.header.headerLength);
  })));
}

const NOT_ENOUGH_DATA = asn1LibraryError(142, 'asn1_d2i_read_bio', 'not enough data', 'a_d2i_fp.c', 211);

export function readDerElement(bytes: Uint8Array): { readonly element: Uint8Array } | { readonly errors: readonly QueuedError[] } {
  let offset = 0;
  let open = 0;
  do {
    if (offset >= bytes.length) return { errors: offset === 0 ? [] : [NOT_ENOUGH_DATA] };
    const outcome = readBerHeader(bytes, offset, Number.MAX_SAFE_INTEGER);
    if ('problem' in outcome) return { errors: [outcome.problem] };
    const { header } = outcome;
    offset += header.headerLength;
    if (header.indefinite) open++;
    else if (open > 0 && header.length === 0 && header.tag === 0) open--;
    else offset += header.length;
    if (offset > bytes.length) return { errors: [NOT_ENOUGH_DATA] };
  } while (open > 0);
  return { element: bytes.subarray(0, offset) };
}
