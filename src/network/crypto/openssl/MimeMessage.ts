import { binaryStringToBytes, bytesToBinaryString, bytesToHex } from '@/crypto/encoding';
import { asn1LibraryError } from './Asn1Dump';
import { decodeBase64Filter, encodeBase64Filter } from './Base64Filter';
import type { QueuedError } from './OpenSslErrorQueue';

const LONGEST_READ = 1023;
const BOUNDARY_BYTES = 16;
const TEXT_HEADER = 'Content-Type: text/plain\r\n\r\n';

export interface LineTreatment {
  readonly text?: boolean;
  readonly binary?: boolean;
  readonly crlfLines?: boolean;
  readonly asciiLines?: boolean;
}

const mimeError = (code: number, routine: string, reason: string, line: number, data?: string): QueuedError =>
  asn1LibraryError(code, routine, reason, 'asn_mime.c', line, data);

const READ = 'SMIME_read_ASN1_ex';
const NO_CONTENT_TYPE = mimeError(209, READ, 'no content type', 420);
const NO_BOUNDARY = mimeError(211, READ, 'no multipart boundary', 432);
const NO_BODY = mimeError(210, READ, 'no multipart body failure', 438);
const NO_SIGNATURE_TYPE = mimeError(212, READ, 'no sig content type', 458);
const invalidType = (routine: string, type: string, line: number): QueuedError => mimeError(205, routine, 'invalid mime type', line, `type: ${type}`);
const invalidSignatureType = (type: string): QueuedError => mimeError(213, READ, 'sig invalid mime type', 466, `type: ${type}`);
export const UNREADABLE_SIGNATURE = mimeError(204, READ, 'asn1 sig parse error', 475);
export const UNREADABLE_STRUCTURE = mimeError(203, READ, 'asn1 parse error', 505);
export const UNDECODABLE_STRUCTURE = mimeError(110, 'b64_read_asn1', 'decode error', 143);
const NO_TEXT_TYPE = mimeError(206, 'SMIME_text', 'mime no content type', 571);

class LineReader {
  private offset = 0;

  constructor(private readonly text: string) {}

  next(): string | null {
    if (this.offset >= this.text.length) return null;
    const newline = this.text.indexOf('\n', this.offset);
    const end = Math.min(newline < 0 ? this.text.length : newline + 1, this.offset + LONGEST_READ);
    const line = this.text.slice(this.offset, end);
    this.offset = end;
    return line;
  }

  rest(): string {
    return this.text.slice(this.offset);
  }
}

function strippedLine(line: string, { binary, crlfLines, asciiLines }: LineTreatment): { readonly text: string; readonly ended: boolean } {
  if (binary) {
    const ending = crlfLines ? '\r\n' : '\n';
    return line.endsWith(ending) ? { text: line.slice(0, -ending.length), ended: true } : { text: line, ended: false };
  }
  let length = line.length;
  let ended = false;
  for (; length > 0; length--) {
    const last = line[length - 1];
    if (last === '\n') ended = true;
    else if (ended && asciiLines && last === ' ') continue;
    else if (last !== '\r') break;
  }
  return { text: line.slice(0, length), ended };
}

export function canonicalContent(content: Uint8Array, treatment: LineTreatment): Uint8Array {
  if (treatment.binary) return content;
  const reader = new LineReader(bytesToBinaryString(content));
  let out = treatment.text ? TEXT_HEADER : '';
  let pending = 0;
  for (let line = reader.next(); line !== null; line = reader.next()) {
    const { text, ended } = strippedLine(line, { asciiLines: treatment.asciiLines });
    if (text !== '') {
      out += '\r\n'.repeat(pending) + text + (ended ? '\r\n' : '');
      pending = 0;
    } else if (treatment.asciiLines) pending++;
    else if (ended) out += '\r\n';
  }
  return binaryStringToBytes(out);
}

interface MimeHeader { readonly name: string | null; readonly value: string | null; readonly parameters: (readonly [string | null, string | null])[] }

const isSpace = (char: string): boolean => /[ \t\n\v\f\r]/.test(char);

function strippedEnds(text: string): string | null {
  const start = [...text].findIndex((char) => char === '"' || !isSpace(char));
  if (start < 0) return null;
  let from = start;
  if (text[start] === '"') {
    if (start + 1 >= text.length) return null;
    from = start + 1;
  }
  for (let end = text.length - 1; end >= from; end--) {
    if (text[end] === '"') return end - 1 === from ? null : text.slice(from, end);
    if (!isSpace(text[end])) return text.slice(from, end + 1);
  }
  return null;
}

type HeaderState = 'start' | 'type' | 'name' | 'value' | 'quote' | 'comment';

function headersFrom(reader: LineReader): readonly MimeHeader[] {
  const headers: MimeHeader[] = [];
  for (let line = reader.next(); line !== null; line = reader.next()) {
    let state: HeaderState = headers.length > 0 && isSpace(line[0]) ? 'name' : 'start';
    let saved: HeaderState = 'type';
    let name: string | null = null;
    let from = 0;
    let at = 0;
    const taken = (): string | null => strippedEnds(line!.slice(from, at));
    const addHeader = (): void => { headers.push({ name: name?.toLowerCase() ?? null, value: taken()?.toLowerCase() ?? null, parameters: [] }); };
    const addParameter = (): void => { headers.at(-1)?.parameters.push([name?.toLowerCase() ?? null, taken()]); };
    for (; at < line.length && line[at] !== '\r' && line[at] !== '\n' && line[at] !== '\0'; at++) {
      const char = line[at];
      if (state === 'start' && char === ':') { state = 'type'; name = taken(); from = at + 1; }
      else if (state === 'type' && char === ';') { addHeader(); name = null; from = at + 1; state = 'name'; }
      else if (state === 'name' && char === '=') { state = 'value'; name = taken(); from = at + 1; }
      else if (state === 'value' && char === ';') { state = 'name'; addParameter(); name = null; from = at + 1; }
      else if (state === 'value' && char === '"') state = 'quote';
      else if (state === 'quote' && char === '"') state = 'value';
      else if ((state === 'type' || state === 'value') && char === '(') { saved = state; state = 'comment'; }
      else if (state === 'comment' && char === ')') state = saved;
    }
    if (state === 'type') addHeader();
    else if (state === 'value') addParameter();
    if (at === 0) break;
  }
  return headers;
}

const contentTypeOf = (headers: readonly MimeHeader[]): MimeHeader | undefined => headers.find(({ name }) => name === 'content-type');

export type Reading<T> = { readonly value: T } | { readonly errors: readonly QueuedError[] };

export function withoutTextHeaders(content: Uint8Array): Reading<Uint8Array> {
  const reader = new LineReader(bytesToBinaryString(content));
  const type = contentTypeOf(headersFrom(reader))?.value ?? null;
  if (type === null) return { errors: [NO_TEXT_TYPE] };
  return type === 'text/plain' ? { value: binaryStringToBytes(reader.rest()) } : { errors: [invalidType('SMIME_text', type, 577)] };
}

function boundaryKind(line: string, boundary: string): 'none' | 'part' | 'final' {
  if (boundary.length + 2 > line.length || !line.startsWith(`--${boundary}`)) return 'none';
  return line.startsWith('--', boundary.length + 2) ? 'final' : 'part';
}

function partsOf(reader: LineReader, boundary: string, treatment: LineTreatment): readonly string[] | null {
  const parts: string[] = [];
  const joint = treatment.binary && !treatment.crlfLines ? '\n' : '\r\n';
  let part: string | null = null;
  let inside = false;
  let first = true;
  let ended = false;
  for (let line = reader.next(); line !== null; line = reader.next()) {
    const kind = boundaryKind(line, boundary);
    if (kind === 'final') return part === null ? parts : [...parts, part];
    if (kind === 'part') { first = true; inside = true; continue; }
    if (!inside) continue;
    const stripped = strippedLine(line, treatment);
    if (first) {
      first = false;
      if (part !== null) parts.push(part);
      part = '';
    } else if (ended) part += joint;
    ended = stripped.ended;
    part += stripped.text;
  }
  return null;
}

export interface ReadMessage { readonly structure: Uint8Array; readonly content: Uint8Array | null; readonly unreadable: QueuedError }

const SIGNATURE_TYPES: ReadonlySet<string> = new Set(['application/x-pkcs7-signature', 'application/pkcs7-signature']);
const OPAQUE_TYPES: ReadonlySet<string> = new Set(['application/x-pkcs7-mime', 'application/pkcs7-mime']);

export function readMessage(message: Uint8Array, treatment: LineTreatment): Reading<ReadMessage> {
  const reader = new LineReader(bytesToBinaryString(message));
  const type = contentTypeOf(headersFrom(reader));
  if (type === undefined || type.value === null) return { errors: [NO_CONTENT_TYPE] };
  const structureIn = (text: string): Uint8Array => decodeBase64Filter(binaryStringToBytes(text), false);
  if (type.value !== 'multipart/signed') {
    return OPAQUE_TYPES.has(type.value)
      ? { value: { structure: structureIn(reader.rest()), content: null, unreadable: UNREADABLE_STRUCTURE } } : { errors: [invalidType(READ, type.value, 497)] };
  }
  const boundary = type.parameters.find(([name]) => name === 'boundary')?.[1] ?? null;
  if (boundary === null) return { errors: [NO_BOUNDARY] };
  const parts = partsOf(reader, boundary, treatment);
  if (parts === null || parts.length !== 2) return { errors: [NO_BODY] };
  const signature = new LineReader(parts[1]);
  const signatureType = contentTypeOf(headersFrom(signature))?.value ?? null;
  if (signatureType === null) return { errors: [NO_SIGNATURE_TYPE] };
  if (!SIGNATURE_TYPES.has(signatureType)) return { errors: [invalidSignatureType(signatureType)] };
  return { value: { structure: structureIn(signature.rest()), content: binaryStringToBytes(parts[0]), unreadable: UNREADABLE_SIGNATURE } };
}

export interface MessageStyle { readonly prefix: 'application/x-pkcs7-' | 'application/pkcs7-'; readonly eol: '\n' | '\r\n' }

export function opaqueMessage(structure: Uint8Array, kind: string | null, { prefix, eol }: MessageStyle): Uint8Array {
  const name = kind === 'compressed-data' ? 'smime.p7z' : 'smime.p7m';
  return binaryStringToBytes([
    'MIME-Version: 1.0', `Content-Disposition: attachment; filename="${name}"`,
    `Content-Type: ${prefix}mime;${kind === null ? '' : ` smime-type=${kind};`} name="${name}"`, 'Content-Transfer-Encoding: base64', '',
    `${encodeBase64Filter(structure, false)}`,
  ].join(eol) + eol);
}

const drawnBoundary = (random: (length: number) => Uint8Array): string => `----${bytesToHex(random(BOUNDARY_BYTES)).toUpperCase()}`;

function signedContentPart(content: Uint8Array, digests: readonly string[], { prefix, eol }: MessageStyle, boundary: string): string {
  const head = [
    'MIME-Version: 1.0', `Content-Type: multipart/signed; protocol="${prefix}signature"; micalg="${digestLabels(digests)}"; boundary="${boundary}"`, '',
    'This is an S/MIME signed message', '', `--${boundary}`, '',
  ].join(eol);
  return `${head}${bytesToBinaryString(content)}`;
}

export function interruptedMultipart(content: Uint8Array, digests: readonly string[], style: MessageStyle, random: (length: number) => Uint8Array): Uint8Array {
  return binaryStringToBytes(signedContentPart(content, digests, style, drawnBoundary(random)));
}

export function multipartMessage(
  content: Uint8Array, structure: Uint8Array, digests: readonly string[], style: MessageStyle, random: (length: number) => Uint8Array,
): Uint8Array {
  const { prefix, eol } = style;
  const boundary = drawnBoundary(random);
  const middle = [
    '', `--${boundary}`, `Content-Type: ${prefix}signature; name="smime.p7s"`, 'Content-Transfer-Encoding: base64',
    'Content-Disposition: attachment; filename="smime.p7s"', '', encodeBase64Filter(structure, false),
  ].join(eol);
  return binaryStringToBytes(`${signedContentPart(content, digests, style, boundary)}${middle}${eol}--${boundary}--${eol}${eol}`);
}

const DIGEST_LABELS: Readonly<Record<string, string>> = { sha1: 'sha1', md5: 'md5', sha256: 'sha-256', sha384: 'sha-384', sha512: 'sha-512' };

function digestLabels(digests: readonly string[]): string {
  let text = '';
  let comma = false;
  let unknown = false;
  for (const digest of digests) {
    if (comma) text += ',';
    const label = DIGEST_LABELS[digest];
    comma = label !== undefined || !unknown;
    if (label !== undefined) text += label;
    else if (!unknown) { text += 'unknown'; unknown = true; }
  }
  return text;
}
