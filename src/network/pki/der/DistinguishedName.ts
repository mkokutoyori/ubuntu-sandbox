import {
  der, children, DerError, expectTag, oidValue, parseDer, stringValue, TAG, type DerNode,
} from './Asn1';
import { compatibleName, MULTILINE_NAME, ONE_LINE_NAME, printedName, RFC2253_NAME } from './NamePrinting';
import { objectByIdentifier, objectByText, objectLongName } from './objectIdentifiers';
import { concatBytes, equalBytes } from '@/crypto/encoding';

interface AttributeType {
  readonly short: string;
  readonly oid: string;
  readonly string: 'utf8' | 'printable' | 'ia5';
}

const ATTRIBUTE_TYPES: readonly AttributeType[] = [
  { short: 'CN', oid: '2.5.4.3', string: 'utf8' },
  { short: 'SN', oid: '2.5.4.4', string: 'utf8' },
  { short: 'serialNumber', oid: '2.5.4.5', string: 'printable' },
  { short: 'C', oid: '2.5.4.6', string: 'printable' },
  { short: 'L', oid: '2.5.4.7', string: 'utf8' },
  { short: 'ST', oid: '2.5.4.8', string: 'utf8' },
  { short: 'street', oid: '2.5.4.9', string: 'utf8' },
  { short: 'O', oid: '2.5.4.10', string: 'utf8' },
  { short: 'OU', oid: '2.5.4.11', string: 'utf8' },
  { short: 'title', oid: '2.5.4.12', string: 'utf8' },
  { short: 'GN', oid: '2.5.4.42', string: 'utf8' },
  { short: 'DC', oid: '0.9.2342.19200300.100.1.25', string: 'ia5' },
  { short: 'UID', oid: '0.9.2342.19200300.100.1.1', string: 'utf8' },
  { short: 'emailAddress', oid: '1.2.840.113549.1.9.1', string: 'ia5' },
];

export interface NameAttribute {
  readonly type: string;
  readonly value: string;
  readonly joined?: boolean;
}

function attributeByName(name: string): AttributeType | undefined {
  const lowered = name.toLowerCase();
  const declared = ATTRIBUTE_TYPES.find((a) => a.short.toLowerCase() === lowered || a.oid === name);
  if (declared !== undefined) return declared;
  const registered = objectByIdentifier(name) ?? objectByText(name);
  return registered === undefined || registered.shortName === registered.oid ? undefined : { short: registered.shortName, oid: registered.oid, string: 'utf8' };
}

const NEXT_VALUE_OF_THE_SAME_NAME = /^\+\s*[A-Za-z0-9.]+\s*=/;

export function isKnownAttributeType(type: string): boolean {
  const known = attributeByName(type);
  return known !== undefined && (known.short === type || known.oid === type);
}

export function canonicalAttributeType(type: string): string {
  return attributeByName(type)?.short ?? type;
}

export function splitDistinguishedName(text: string): NameAttribute[] {
  const attributes: NameAttribute[] = [];
  const source = text.startsWith('/') ? text.slice(1).split('/').join('\u0000') : text;
  const separator = text.startsWith('/') ? '\u0000' : ',';
  let current = '';
  let joined = false;
  const flush = (): void => {
    const piece = current.trim();
    current = '';
    if (piece === '') return;
    const eq = piece.indexOf('=');
    if (eq <= 0) throw new DerError(`invalid distinguished name component "${piece}"`);
    attributes.push({ type: piece.slice(0, eq).trim(), value: piece.slice(eq + 1).trim(), ...(joined ? { joined } : {}) });
  };
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (ch === '\\' && i + 1 < source.length) { current += source[++i]; continue; }
    if (ch === separator) { flush(); joined = false; continue; }
    if (ch === '+' && current.includes('=') && NEXT_VALUE_OF_THE_SAME_NAME.test(source.slice(i))) { flush(); joined = true; continue; }
    current += ch;
  }
  flush();
  return attributes;
}

export function canonicalDistinguishedName(text: string): string {
  return renderDistinguishedName(splitDistinguishedName(text));
}

export function renderDistinguishedName(attributes: readonly NameAttribute[]): string {
  return attributes.map(({ type, value, joined }, index) => {
    const escaped = value.replace(/([,\\])/g, '\\$1').replace(/\+(?=\s*[A-Za-z0-9.]+\s*=)/g, '\\+');
    return `${index === 0 ? '' : joined === true ? '+' : ','}${attributeByName(type)?.short ?? type}=${escaped}`;
  }).join('');
}

function encodeValue(kind: AttributeType['string'], value: string): Uint8Array {
  if (kind === 'ia5') return der.ia5String(value);
  if (kind === 'printable' && /^[A-Za-z0-9 '()+,\-./:=?]*$/.test(value)) return der.printableString(value);
  return der.utf8String(value);
}

export function encodeName(text: string): Uint8Array {
  const rdns: Uint8Array[][] = [];
  for (const { type, value, joined } of splitDistinguishedName(text)) {
    const known = attributeByName(type);
    if (!known && !/^\d+(\.\d+)+$/.test(type)) throw new DerError(`unknown attribute type ${type}`);
    const pair = der.sequence(der.oid(known?.oid ?? type), encodeValue(known?.string ?? 'utf8', value));
    if (joined === true && rdns.length > 0) rdns[rdns.length - 1].push(pair);
    else rdns.push([pair]);
  }
  return der.sequence(...rdns.map((pairs) => der.setOf(...pairs)));
}

function attributeText(value: DerNode): string {
  if (value.tag === 0x1e) return String.fromCharCode(...Array.from({ length: value.content.length >> 1 }, (_, i) => (value.content[2 * i] << 8) | value.content[2 * i + 1]));
  if (value.tag === 0x14) return String.fromCharCode(...value.content);
  return stringValue(value);
}

export function decodeName(node: DerNode): string {
  expectTag(node, TAG.SEQUENCE, 'Name');
  const attributes: NameAttribute[] = [];
  for (const rdn of children(node)) {
    expectTag(rdn, TAG.SET, 'RelativeDistinguishedName');
    children(rdn).forEach((pair, index) => {
      const [oid, value] = children(pair);
      const dotted = oidValue(oid);
      attributes.push({ type: attributeByName(dotted)?.short ?? dotted, value: attributeText(value), ...(index > 0 ? { joined: true } : {}) });
    });
  }
  return renderDistinguishedName(attributes);
}

const LIBLDAP_ATTRIBUTE_NAMES: Readonly<Record<string, string>> = {
  CN: 'cn', SN: 'sn', GN: 'givenName', C: 'c', L: 'l', ST: 'st', O: 'o', OU: 'ou', title: 'title', DC: 'dc', emailAddress: 'email',
};

export function ldapDistinguishedName(text: string): string {
  return splitDistinguishedName(text).reverse().map(({ type, value }) => {
    const known = attributeByName(type);
    const name = known === undefined ? type : LIBLDAP_ATTRIBUTE_NAMES[known.short] ?? known.oid;
    return `${name}=${value.replace(/([,\\+"<>;])/g, '\\$1')}`;
  }).join(',');
}

function printedText(text: string, print: (name: DerNode) => string, separator: string): string {
  try { return print(parseDer(encodeName(text))); } catch (error) {
    if (error instanceof DerError) return splitDistinguishedName(text).map(({ type, value }) => `${type}=${value}`).join(separator);
    throw error;
  }
}

export function opensslDistinguishedName(text: string): string {
  return printedText(text, (name) => printedName(name, ONE_LINE_NAME), ', ');
}

export function curlDistinguishedName(text: string): string {
  return splitDistinguishedName(text).map(({ type, value }) => `${type}=${value}`).join('; ');
}

export function slashDistinguishedName(text: string): string {
  return printedText(text, compatibleName, '/');
}

export function rfc2253DistinguishedName(text: string): string {
  return printedText(text, (name) => printedName(name, RFC2253_NAME), ',');
}

export function longAttributeName(type: string): string {
  return objectLongName(attributeByName(type)?.oid ?? type);
}

export function attributeTypeNamed(name: string): string | undefined {
  return attributeByName(name)?.short;
}

export function multilineDistinguishedName(text: string, indent: string): string {
  return printedText(text, (name) => printedName(name, MULTILINE_NAME, indent.length), '\n');
}

export function sameName(left: string, right: string): boolean {
  return left === right || equalBytes(canonicalNameBytes(parseDer(encodeName(left))), canonicalNameBytes(parseDer(encodeName(right))));
}

export function canonicalNameBytes(name: DerNode): Uint8Array {
  const sets = children(name).map((rdn) => der.set(...children(rdn).map((pair) => {
    const [oid, value] = children(pair);
    return der.sequence(oid.raw, der.utf8String(stringValue(value).trim().replace(/[ \t\n\v\f\r]+/g, ' ').replace(/[A-Z]/g, (letter) => letter.toLowerCase())));
  })));
  return concatBytes(sets);
}
