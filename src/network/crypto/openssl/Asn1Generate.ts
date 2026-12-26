import { concatBytes, fileTextToBytes, bytesToBinaryString, hexToBytes, bytesToUtf8, utf8ToBytes } from '@/crypto/encoding';
import { der, DerError, parseDer, TAG, timeValue } from '@/network/pki/der/Asn1';
import { objectByText } from '@/network/pki/der/objectIdentifiers';
import { asn1LibraryError, readBerHeader } from './Asn1Dump';
import type { QueuedError } from './OpenSslErrorQueue';
import type { ConfigFile } from './OpenSslConfig';

type StringFormat = 'ascii' | 'utf8' | 'hex' | 'bitlist';

interface Wrapping { readonly tag: number; readonly tagClass: number; readonly constructed: boolean; readonly padded: boolean }

interface Description {
  readonly implicit: { readonly tag: number; readonly tagClass: number } | null;
  readonly wrappings: readonly Wrapping[];
  readonly format: StringFormat;
  readonly type: number;
  readonly value: string | null;
}

export class Asn1GenerationError extends Error {
  constructor(readonly queue: readonly QueuedError[]) { super(queue[0]?.reason ?? 'asn1'); }
}

const CONTEXT = 0x80;
const MAXIMUM_NESTING = 50;
const MAXIMUM_WRAPPINGS = 20;
const VISIBLE_STRING = 0x1a;

const TYPE_NAMES: Readonly<Record<string, number>> = {
  BOOL: TAG.BOOLEAN, BOOLEAN: TAG.BOOLEAN, NULL: TAG.NULL, INT: TAG.INTEGER, INTEGER: TAG.INTEGER, ENUM: TAG.ENUMERATED, ENUMERATED: TAG.ENUMERATED,
  OID: TAG.OID, OBJECT: TAG.OID, UTCTIME: TAG.UTC_TIME, UTC: TAG.UTC_TIME, GENERALIZEDTIME: TAG.GENERALIZED_TIME, GENTIME: TAG.GENERALIZED_TIME,
  OCT: TAG.OCTET_STRING, OCTETSTRING: TAG.OCTET_STRING, BITSTR: TAG.BIT_STRING, BITSTRING: TAG.BIT_STRING, UNIVERSALSTRING: 0x1c, UNIV: 0x1c,
  IA5: TAG.IA5_STRING, IA5STRING: TAG.IA5_STRING, UTF8: TAG.UTF8_STRING, UTF8STRING: TAG.UTF8_STRING, BMP: 0x1e, BMPSTRING: 0x1e,
  VISIBLESTRING: VISIBLE_STRING, VISIBLE: VISIBLE_STRING, PRINTABLESTRING: TAG.PRINTABLE_STRING, PRINTABLE: TAG.PRINTABLE_STRING, T61: 0x14,
  T61STRING: 0x14, TELETEXSTRING: 0x14, GENERALSTRING: 0x1b, GENSTR: 0x1b, NUMERIC: 0x12, NUMERICSTRING: 0x12,
  SEQUENCE: TAG.SEQUENCE, SEQ: TAG.SEQUENCE, SET: TAG.SET,
};

const MODIFIERS: ReadonlySet<string> = new Set([
  'EXP', 'EXPLICIT', 'IMP', 'IMPLICIT', 'OCTWRAP', 'SEQWRAP', 'SETWRAP', 'BITWRAP', 'FORM', 'FORMAT',
]);

const WRAPPERS: Readonly<Record<string, Wrapping>> = {
  SEQWRAP: { tag: 0x10, tagClass: 0, constructed: true, padded: false }, SETWRAP: { tag: 0x11, tagClass: 0, constructed: true, padded: false },
  BITWRAP: { tag: 0x03, tagClass: 0, constructed: false, padded: true }, OCTWRAP: { tag: 0x04, tagClass: 0, constructed: false, padded: false },
};

const TAG_CLASSES: Readonly<Record<string, number>> = { U: 0x00, A: 0x40, P: 0xc0, C: CONTEXT };

const FORMATS: readonly (readonly [string, StringFormat])[] = [['ASCII', 'ascii'], ['UTF8', 'utf8'], ['HEX', 'hex'], ['BITLIST', 'bitlist']];

const generation = (code: number, routine: string, reason: string, line: number, data?: string): QueuedError =>
  asn1LibraryError(code, routine, reason, 'asn1_gen.c', line, data);

const UNKNOWN_TAG = generation(194, 'ASN1_generate_v3', 'unknown tag', 91);

function refuse(...queue: readonly QueuedError[]): never {
  throw new Asn1GenerationError(queue);
}

function refuseTag(error: QueuedError): never {
  return refuse(error, UNKNOWN_TAG);
}

function tagging(written: string | null): { readonly tag: number; readonly tagClass: number } {
  const match = /^\s*(\d*)(.?)/s.exec(written ?? '');
  if (written === null || match === null) return refuse(UNKNOWN_TAG);
  const letter = match[2];
  if (letter !== '' && TAG_CLASSES[letter] === undefined) {
    return refuseTag(generation(186, 'parse_tagging', 'invalid modifier', 396, `Char=${letter}`));
  }
  return { tag: Number(match[1] === '' ? '0' : match[1]), tagClass: letter === '' ? CONTEXT : TAG_CLASSES[letter] };
}

function describe(text: string): Description {
  let implicit: Description['implicit'] = null;
  const wrappings: Wrapping[] = [];
  let format: StringFormat = 'ascii';
  let rest = text;
  const append = (wrapping: Wrapping, acceptsImplicit: boolean): void => {
    if (implicit !== null && !acceptsImplicit) refuseTag(generation(179, 'append_exp', 'illegal implicit tag', 478));
    if (wrappings.length === MAXIMUM_WRAPPINGS) refuseTag(generation(174, 'append_exp', 'depth exceeded', 483));
    wrappings.push(implicit === null ? wrapping : { ...wrapping, tag: implicit.tag, tagClass: implicit.tagClass });
    implicit = null;
  };
  for (;;) {
    const trimmed = rest.replace(/^\s+/, '');
    const comma = trimmed.indexOf(',');
    const element = (comma < 0 ? trimmed : trimmed.slice(0, comma)).trimEnd();
    const colon = element.indexOf(':');
    const name = (colon < 0 ? element : element.slice(0, colon)).toUpperCase();
    const value = colon < 0 ? null : element.slice(colon + 1);
    const type = TYPE_NAMES[name];
    if (type !== undefined) {
      if (colon < 0 && comma >= 0) refuseTag(generation(189, 'asn1_cb', 'missing value', 276));
      return { implicit, wrappings, format, type, value: colon < 0 ? null : trimmed.slice(colon + 1) };
    }
    if (!MODIFIERS.has(name)) refuseTag(generation(194, 'asn1_cb', 'unknown tag', 266, `tag=${trimmed}`));
    if (name === 'IMP' || name === 'IMPLICIT') {
      if (implicit !== null) refuseTag(generation(181, 'asn1_cb', 'illegal nested tagging', 287));
      implicit = tagging(value);
    } else if (name === 'EXP' || name === 'EXPLICIT') append({ ...tagging(value), constructed: true, padded: false }, false);
    else if (name === 'FORM' || name === 'FORMAT') {
      const known = value === null ? undefined : FORMATS.find(([prefix]) => value.startsWith(prefix));
      if (known === undefined) refuseTag(generation(160, 'asn1_cb', 'unknown format', value === null ? 325 : 337));
      else format = known[1];
    } else append(WRAPPERS[name], true);
    if (comma < 0) return { implicit, wrappings, format, type: -1, value: null };
    rest = trimmed.slice(comma + 1);
  }
}

const v3Failure = (code: number, routine: string, reason: string, line: number, data?: string): QueuedError => ({
  code: 0x11000000 + code, library: 'X509 V3 routines', routine, reason, file: '../crypto/x509/v3_utl.c', line, ...(data === undefined ? {} : { data }),
});

const ILLEGAL_HEX_DIGIT: QueuedError = {
  code: 0x07800066, library: 'common libcrypto routines', routine: 'hexstr2buf_sep', reason: 'illegal hex digit', file: '../crypto/o_str.c', line: 160,
};

function badValue(value: string, code: number, reason: string, line: number, ...before: readonly QueuedError[]): never {
  return refuse(...before, generation(code, 'asn1_str2type', reason, line, `string=${value}`));
}

function malformed(code: number, reason: string, line: number): never {
  return refuse(generation(code, 'asn1_str2type', reason, line));
}

function integerOf(value: string): bigint {
  const match = /^(-?)(?:0[xX]([0-9a-fA-F]+)|(\d+))$/.exec(value);
  if (match === null) return badValue(value, 180, 'illegal integer', 622, v3Failure(0x64, 's2i_ASN1_INTEGER', 'bn dec2bn error', 231));
  const magnitude = match[2] === undefined ? BigInt(match[3]) : BigInt(`0x${match[2]}`);
  return match[1] === '-' ? -magnitude : magnitude;
}

function bitList(value: string): Uint8Array {
  const positions = value.split(',').map((entry) => entry.trim());
  if (positions.some((entry) => !/^\d+$/.test(entry))) badValue(value, 188, 'list error', 716);
  const bits = positions.map(Number);
  const bytes = new Uint8Array(Math.floor(Math.max(...bits) / 8) + 1);
  for (const bit of bits) bytes[bit >> 3] |= 0x80 >> (bit & 7);
  let unused = 0;
  while (unused < 7 && (bytes[bytes.length - 1] & (1 << unused)) === 0) unused++;
  return der.bitString(bytes, unused);
}

function wideCharacters(text: string, width: 2 | 4): Uint8Array {
  const points = Array.from(text, (character) => character.codePointAt(0) ?? 0);
  return Uint8Array.from(points.flatMap((point) => Array.from({ length: width }, (_, index) => (point >>> (8 * (width - 1 - index))) & 0xff)));
}

function characterString(type: number, value: string, format: StringFormat): Uint8Array {
  if (format !== 'ascii' && format !== 'utf8') return malformed(177, 'illegal format', 673);
  const written = fileTextToBytes(value);
  const characters = format === 'utf8' ? bytesToUtf8(written) : bytesToBinaryString(written);
  const illegal = (type === TAG.PRINTABLE_STRING && !/^[A-Za-z0-9 '()+,\-./:=?]*$/.test(characters))
    || (type === 0x12 && !/^[0-9 ]*$/.test(characters))
    || (type === TAG.IA5_STRING && Array.from(characters).some((character) => (character.codePointAt(0) ?? 0) > 0x7f));
  if (illegal) {
    badValue(value, 0xc0100, 'malloc failure', 680, asn1LibraryError(124, 'ASN1_mbstring_ncopy', 'illegal characters', 'a_mbstr.c', 110));
  }
  if (type === TAG.UTF8_STRING) return der.tagged(type, utf8ToBytes(characters));
  if (type === 0x1e) return der.tagged(type, wideCharacters(characters, 2));
  if (type === 0x1c) return der.tagged(type, wideCharacters(characters, 4));
  return der.tagged(type, Uint8Array.from(Array.from(characters, (character) => character.charCodeAt(0))));
}

function primitive({ type, value, format }: Description): Uint8Array {
  const text = value ?? '';
  switch (type) {
    case TAG.NULL: return text === '' ? der.null() : malformed(182, 'illegal null value', 594);
    case TAG.BOOLEAN: {
      if (format !== 'ascii') return malformed(190, 'not ascii format', 601);
      if (/^(TRUE|true|Y|y|YES|yes)$/.test(text)) return der.boolean(true);
      if (/^(FALSE|false|N|n|NO|no)$/.test(text)) return der.boolean(false);
      return badValue(text, 176, 'illegal boolean', 608, v3Failure(0x68, 'X509V3_get_value_bool', 'invalid boolean string', 289, `name=<NULL>, value=${text}`));
    }
    case TAG.INTEGER: case TAG.ENUMERATED:
      if (format !== 'ascii') return malformed(185, 'integer not ascii format', 616);
      return der.tagged(type, parseDer(der.integer(integerOf(text))).content);
    case TAG.OID: {
      if (format !== 'ascii') return malformed(191, 'object not ascii format', 629);
      const object = objectByText(text);
      return object === undefined
        ? badValue(text, 183, 'illegal object', 633, { code: 0x04000067, library: 'object identifier routines', routine: 'OBJ_txt2obj', reason: 'unknown object name', file: '../crypto/objects/obj_dat.c', line: 377 })
        : der.oid(object.oid);
    }
    case TAG.UTC_TIME: case TAG.GENERALIZED_TIME: {
      if (format !== 'ascii') return malformed(193, 'time not ascii format', 641);
      const encoded = der.tagged(type, fileTextToBytes(text));
      try { timeValue(parseDer(encoded)); } catch (error) {
        if (error instanceof DerError) return badValue(text, 184, 'illegal time value', 654);
        throw error;
      }
      return encoded;
    }
    case TAG.OCTET_STRING: case TAG.BIT_STRING: {
      const wrap = (bytes: Uint8Array): Uint8Array => (type === TAG.BIT_STRING ? der.bitString(bytes) : der.octetString(bytes));
      if (format === 'hex') {
        const digits = text.replace(/:/g, '');
        if (digits.length % 2 === 1 || !/^[0-9a-fA-F]*$/.test(digits)) return badValue(text, 178, 'illegal hex', 695, ILLEGAL_HEX_DIGIT);
        return wrap(hexToBytes(digits));
      }
      if (format === 'ascii') return wrap(fileTextToBytes(text));
      if (format === 'bitlist' && type === TAG.BIT_STRING) return bitList(text);
      return malformed(175, 'illegal bitstring format', 722);
    }
    case -1: return badValue(text, 196, 'unsupported type', 736);
    default: return characterString(type, text, format);
  }
}

function compound(description: Description, config: ConfigFile | null, depth: number): Uint8Array {
  if (config === null) return refuse(generation(192, 'ASN1_generate_v3', 'sequence or set needs config', 91));
  if (depth >= MAXIMUM_NESTING) return refuse(generation(181, 'ASN1_generate_v3', 'illegal nested tagging', 91));
  const members = description.value === null || description.value === '' ? [] : config.sections.get(description.value);
  if (members === undefined) return refuse();
  const encoded = members.map(([, value]) => generate(value, config, depth + 1));
  return description.type === TAG.SET ? der.setOf(...encoded) : der.sequence(...encoded);
}

function element(tag: number, tagClass: number, constructed: boolean, content: Uint8Array): Uint8Array {
  const first = tagClass | (constructed ? 0x20 : 0);
  if (tag < 0x1f) return der.tagged(first | tag, content);
  const digits: number[] = [];
  for (let rest = tag; rest > 0; rest = Math.floor(rest / 128)) digits.unshift((rest % 128) | (digits.length === 0 ? 0 : 0x80));
  const short = der.tagged(0, content);
  return concatBytes([Uint8Array.of(first | 0x1f, ...digits), short.slice(1)]);
}

function generate(text: string, config: ConfigFile | null, depth: number): Uint8Array {
  const description = describe(text);
  let encoded = description.type === TAG.SEQUENCE || description.type === TAG.SET ? compound(description, config, depth) : primitive(description);
  if (description.implicit !== null) {
    const outcome = readBerHeader(encoded, 0, encoded.length);
    if ('problem' in outcome) return refuse(outcome.problem);
    const { tag, tagClass } = description.implicit;
    const constructed = outcome.header.constructed || (tagClass === 0 && (tag === 0x10 || tag === 0x11));
    encoded = element(tag, tagClass, constructed, encoded.slice(outcome.header.headerLength));
  }
  for (const wrapping of [...description.wrappings].reverse()) {
    encoded = element(wrapping.tag, wrapping.tagClass, wrapping.constructed, wrapping.padded ? concatBytes([Uint8Array.of(0), encoded]) : encoded);
  }
  return encoded;
}

export function generateAsn1(text: string, config: ConfigFile | null): Uint8Array {
  return generate(text, config, 0);
}
