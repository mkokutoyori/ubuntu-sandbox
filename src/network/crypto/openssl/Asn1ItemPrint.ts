import { ASN1_ITEMS, type Asn1Field, type SelectedField } from '@/network/pki/der/asn1Items';
import { bitStringBytes, children, contextTag, DerError, integerValue, oidValue, stringValue, TAG, timeValue, type DerNode } from '@/network/pki/der/Asn1';
import { COMPATIBLE_NAME, embeddedName, isCompatibleStyle, printedName, type NamePrintingStyle } from '@/network/pki/der/NamePrinting';
import { asn1TagName } from '@/network/pki/der/asn1TagNames';
import { objectByIdentifier } from '@/network/pki/der/objectIdentifiers';
import { asn1LibraryError, dumpAsn1 } from './Asn1Dump';
import type { QueuedError } from './OpenSslErrorQueue';
import { opensslDate, opensslHexDump } from './OpenSslText';

const ANY = 'ASN1_ANY';

const PRINTABLE_TAGS: readonly number[] = [0x03, 0x0c, 0x12, 0x13, 0x14, 0x16, 0x1c, 0x1e, 0x30];
const DISPLAY_TAGS: readonly number[] = [0x0c, 0x16, 0x1a, 0x1e];
const DIRECTORY_TAGS: readonly number[] = [0x0c, 0x13, 0x14, 0x1c, 0x1e];

const PRIMITIVE_TAGS: Readonly<Record<string, readonly number[]>> = {
  ASN1_OBJECT: [0x06], ASN1_IA5STRING: [0x16], ASN1_SEQUENCE: [0x30], X509_NAME: [0x30], X509_PUBKEY: [0x30], ASN1_OCTET_STRING: [0x04],
  ASN1_OCTET_STRING_NDEF: [0x04], ASN1_INTEGER: [0x02], ASN1_NULL: [0x05], ASN1_BIT_STRING: [0x03], ASN1_BMPSTRING: [0x1e],
  ASN1_BOOLEAN: [0x01], ASN1_FBOOLEAN: [0x01], ASN1_TBOOLEAN: [0x01], ASN1_ENUMERATED: [0x0a], ASN1_GENERALIZEDTIME: [0x18],
  ASN1_GENERALSTRING: [0x1b], ASN1_PRINTABLESTRING: [0x13], ASN1_T61STRING: [0x14], ASN1_UNIVERSALSTRING: [0x1c], ASN1_UTCTIME: [0x17],
  ASN1_UTF8STRING: [0x0c], ASN1_VISIBLESTRING: [0x1a], ASN1_TIME: [0x17, 0x18], ASN1_PRINTABLE: PRINTABLE_TAGS, DISPLAYTEXT: DISPLAY_TAGS,
  DIRECTORYSTRING: DIRECTORY_TAGS, BIGNUM: [0x02], CBIGNUM: [0x02], INT32: [0x02], ZINT32: [0x02], LONG: [0x02], ZLONG: [0x02], UINT32: [0x02],
  ZUINT32: [0x02], INT64: [0x02], UINT64: [0x02], ZINT64: [0x02], ZUINT64: [0x02],
};

const NATIVE_INTEGERS: ReadonlySet<string> = new Set([
  'INT32', 'ZINT32', 'LONG', 'ZLONG', 'UINT32', 'ZUINT32', 'INT64', 'UINT64', 'ZINT64', 'ZUINT64',
]);

const DEFAULT_BOOLEAN: Readonly<Record<string, string>> = { ASN1_BOOLEAN: 'BOOL ABSENT', ASN1_FBOOLEAN: 'FALSE', ASN1_TBOOLEAN: 'TRUE' };

const DECIMAL_LIMIT_BITS = 128;

export class Asn1ItemError extends Error {
  constructor(readonly queue: readonly QueuedError[]) { super(queue[0]?.reason ?? 'asn1'); }
}

const WRONG_TAG = asn1LibraryError(168, 'asn1_check_tlen', 'wrong tag', 'tasn_dec.c', 1156);

const nestedError = (routine: string, line: number, data?: string): QueuedError =>
  asn1LibraryError(0x8010a, routine, 'nested asn1 error', 'tasn_dec.c', line, data);

function wrongTag(item: string): readonly QueuedError[] {
  return [WRONG_TAG, ASN1_ITEMS[item] === undefined ? nestedError('asn1_d2i_ex_primitive', 716) : nestedError('asn1_item_embed_d2i', 322, `Type=${item}`)];
}

function insideField(field: Asn1Field, owner: string, body: () => string): string {
  try { return body(); } catch (error) {
    if (!(error instanceof Asn1ItemError)) throw error;
    throw new Asn1ItemError([...error.queue, nestedError('asn1_template_noexp_d2i', 646, `Field=${field[0]}, Type=${owner}`)]);
  }
}

interface Located { readonly field: Asn1Field; readonly node: DerNode | null }

const flagsOf = (field: Asn1Field): string => field[2] ?? '';
const isStack = (field: Asn1Field): boolean => /[st]/.test(flagsOf(field));

function accepts(item: string, tag: number): boolean {
  if (item === ANY) return true;
  const primitive = PRIMITIVE_TAGS[item];
  if (primitive !== undefined) return primitive.includes(tag);
  const definition = ASN1_ITEMS[item];
  if (definition === undefined) return false;
  if (definition.kind === 'sequence') return tag === TAG.SEQUENCE;
  return definition.fields.some((field) => !('by' in field) && fieldAccepts(field, tag));
}

function fieldAccepts(field: Asn1Field, tag: number): boolean {
  const flags = flagsOf(field);
  if (/[ie]/.test(flags)) return (tag & ~0x20) === contextTag(field[3] ?? 0, false);
  if (flags.includes('s')) return tag === TAG.SEQUENCE;
  if (flags.includes('t')) return tag === TAG.SET;
  return accepts(field[1], tag);
}

function unwrapped(field: Asn1Field, node: DerNode): DerNode {
  if (!flagsOf(field).includes('e')) return node;
  const [inner] = children(node);
  if (inner === undefined) throw new DerError('explicit tag without content');
  return inner;
}

function selectedField(field: SelectedField, located: readonly Located[]): Asn1Field {
  const selector = located.find((candidate) => candidate.field[0] === field.by)?.node;
  return (selector === null || selector === undefined ? undefined : field.cases[oidValue(selector)]) ?? field.otherwise;
}

function locate(item: string, node: DerNode): readonly Located[] {
  const pending = children(node);
  const located: Located[] = [];
  for (const declared of ASN1_ITEMS[item].fields) {
    const field = 'by' in declared ? selectedField(declared, located) : declared;
    const present = pending.length > 0 && fieldAccepts(field, pending[0].tag);
    if (!present && !flagsOf(field).includes('o')) {
      throw new Asn1ItemError(pending.length === 0
        ? [asn1LibraryError(121, 'asn1_item_embed_d2i', 'field missing', 'tasn_dec.c', 425, `Field=${field[0]}, Type=${item}`)]
        : [...wrongTag(field[1]), nestedError('asn1_template_noexp_d2i', 646, `Field=${field[0]}, Type=${item}`)]);
    }
    located.push({ field, node: present ? unwrapped(field, pending.shift()!) : null });
  }
  if (pending.length > 0) {
    throw new Asn1ItemError([asn1LibraryError(148, 'asn1_item_embed_d2i', 'sequence length mismatch', 'tasn_dec.c', 400, `Type=${item}`)]);
  }
  return located;
}

const pad = (indent: number): string => ' '.repeat(indent);

function heading(indent: number, fieldName: string | null, structureName: string | null): string {
  const shown = fieldName === null ? structureName : structureName === null ? fieldName : `${fieldName} (${structureName})`;
  return shown === null ? pad(indent) : `${pad(indent)}${shown}: `;
}

export function asn1IntegerText(value: bigint): string {
  const magnitude = value < 0n ? -value : value;
  if (magnitude.toString(2).length < DECIMAL_LIMIT_BITS) return value.toString();
  const hex = magnitude.toString(16).toUpperCase();
  return `${value < 0n ? '-' : ''}0x${hex.length % 2 === 1 ? '0' : ''}${hex}`;
}

function objectText(node: DerNode): string {
  const dotted = oidValue(node);
  const known = objectByIdentifier(dotted);
  return known === undefined ? `${dotted} (${dotted})` : `${known.longName} (${dotted})`;
}

function octets(node: DerNode, indent: number, isBits: boolean): string {
  const { bytes, unusedBits } = isBits ? bitStringBytes({ ...node, tag: TAG.BIT_STRING }) : { bytes: node.content, unusedBits: 0 };
  return `${isBits ? ` (${unusedBits} unused bits)` : ''}\n${opensslHexDump(bytes, pad(indent + 2)).map((line) => `${line}\n`).join('')}`;
}

function primitiveBody(item: string, node: DerNode, indent: number): string {
  if (item === 'BIGNUM' || item === 'CBIGNUM') return `${integerValue({ ...node, tag: TAG.INTEGER }).toString(16).toUpperCase()}\n`;
  if (NATIVE_INTEGERS.has(item)) return `${integerValue({ ...node, tag: TAG.INTEGER })}\n`;
  const accepted = PRIMITIVE_TAGS[item];
  const tag = item === ANY || accepted.includes(node.tag) ? node.tag : accepted[0];
  const typed = { ...node, tag };
  const typeName = item === ANY ? `${asn1TagName(tag & 0x1f)}:` : '';
  if (tag === TAG.NULL) return 'NULL\n';
  if (item === ANY && (tag & 0xc0) !== 0) return `(unknown):\n${dumpAsn1(node.raw, { indented: indent > 0 }).text}`;
  switch (tag) {
    case TAG.BOOLEAN: return `${typeName}${node.content[0] === 0 ? 'FALSE' : 'TRUE'}\n`;
    case TAG.INTEGER: case TAG.ENUMERATED: return `${typeName}${asn1IntegerText(integerValue({ ...node, tag: TAG.INTEGER }))}\n`;
    case TAG.UTC_TIME: case TAG.GENERALIZED_TIME: return `${typeName}${opensslDate(timeValue(typed))}\n`;
    case TAG.OID: return `${typeName}${objectText(typed)}\n`;
    case TAG.OCTET_STRING: case TAG.BIT_STRING: return `${typeName}${octets(typed, indent, tag === TAG.BIT_STRING)}`;
    case TAG.SEQUENCE: case TAG.SET: return `${typeName}\n${dumpAsn1(node.raw, { indented: indent > 0 }).text}`;
    default: return `${typeName}${stringValue(node)}\n`;
  }
}

function printItem(
  item: string, node: DerNode | null, indent: number, fieldName: string | null, structureName: string | null, withoutHeading: boolean, names: NamePrintingStyle,
): string {
  const title = withoutHeading ? '' : heading(indent, fieldName, structureName);
  if (node === null) {
    return DEFAULT_BOOLEAN[item] === undefined ? `${title}<ABSENT>\n` : `${heading(indent, fieldName, structureName)}${DEFAULT_BOOLEAN[item]}\n`;
  }
  if (item === 'X509_NAME') return `${title}${isCompatibleStyle(names) ? embeddedName(node, names) : printedName(node, names, indent)}\n`;
  if (item === 'X509_PUBKEY') return `${title}${printItem('X509_PUBKEY_INTERNAL', node, indent, null, 'X509_PUBKEY', false, names)}`;
  const definition = ASN1_ITEMS[item];
  if (definition === undefined) return `${heading(indent, fieldName, structureName)}${primitiveBody(item, node, indent)}`;
  if (definition.kind === 'wrapper') return printField({ field: definition.fields[0] as Asn1Field, node }, indent, names);
  if (definition.kind === 'choice') {
    const chosen = definition.fields.find((field): field is Asn1Field => !('by' in field) && fieldAccepts(field, node.tag));
    if (chosen === undefined) {
      throw new Asn1ItemError([asn1LibraryError(143, 'asn1_item_embed_d2i', 'no matching choice type', 'tasn_dec.c', 256, `Type=${item}`)]);
    }
    return printField({ field: chosen, node: unwrapped(chosen, node) }, indent, names);
  }
  return `${title}${fieldName !== null || structureName !== null ? '\n' : ''}${locate(item, node).map((located) => insideField(located.field, item, () => printField(located, indent + 2, names))).join('')}`;
}

function printField({ field, node }: Located, indent: number, names: NamePrintingStyle): string {
  if (!isStack(field)) return printItem(field[1], node, indent, field[0], null, false, names);
  const members = node === null ? [] : children(node);
  const body = members.length === 0
    ? `${pad(indent + 2)}<${node === null ? 'ABSENT' : 'EMPTY'}>\n`
    : members.map((member) => {
      if (!accepts(field[1], member.tag)) throw new Asn1ItemError(wrongTag(field[1]));
      return printItem(field[1], member, indent + 2, null, null, true, names);
    }).join('\n');
  return `${pad(indent)}${field[0]}:\n${body}`;
}

export function asn1ItemText(item: string, node: DerNode, structureName: string | null = item, names: NamePrintingStyle = COMPATIBLE_NAME): string {
  if (!accepts(item, node.tag)) throw new Asn1ItemError(wrongTag(item));
  return printItem(item, node, 0, null, structureName, false, names);
}
