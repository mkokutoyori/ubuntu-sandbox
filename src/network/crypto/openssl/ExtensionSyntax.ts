import { concatBytes, hexToBytes, utf8ToBytes } from '@/crypto/encoding';
import { der, TAG } from '@/network/pki/der/Asn1';
import { attributeTypeNamed, encodeName, renderDistinguishedName, type NameAttribute } from '@/network/pki/der/DistinguishedName';
import { objectByText } from '@/network/pki/der/objectIdentifiers';
import { addressBytes } from '@/network/pki/der/X509Der';
import { Asn1GenerationError, generateAsn1 } from './Asn1Generate';
import type { ConfigFile } from './OpenSslConfig';
import type { QueuedError } from './OpenSslErrorQueue';

const REASONS = {
  'bn dec2bn error': 0x64, 'extension setting not supported': 0x67, 'invalid boolean string': 0x68, 'invalid extension string': 0x69, 'invalid name': 0x6a,
  'invalid empty name': 0x6c, 'invalid null value': 0x6d, 'invalid object identifier': 0x6e, 'unknown bit string argument': 0x6f, 'extension name error': 0x73,
  'extension value error': 0x74, 'unsupported option': 0x75, 'bad ip address': 0x76, 'bad object': 0x77, 'unknown option': 0x78, 'no issuer certificate': 0x79,
  'unable to get issuer keyid': 0x7b, 'missing value': 0x7c, 'no subject details': 0x7d, 'no issuer details': 0x7f, 'error in extension': 0x80,
  'unknown extension': 0x81, 'unknown extension name': 0x82, 'invalid policy identifier': 0x86, 'invalid section': 0x87, 'expected a section name': 0x89,
  'invalid option': 0x8a, 'invalid number': 0x8c, 'invalid numbers': 0x8d, 'invalid syntax': 0x8f, 'othername error': 0x93,
  'dirname error': 0x95, 'section not found': 0x96, 'illegal empty extension': 0x97, 'incorrect policy syntax tag': 0x98, 'invalid proxy policy setting': 0x99,
  'no proxy cert policy language defined': 0x9a, 'policy language already defined': 0x9b, 'policy path length': 0x9c, 'policy path length already defined': 0x9d,
  'policy when proxy language requires no policy': 0x9f, 'distpoint already set': 0xa0, 'invalid multiple rdns': 0xa1,
} as const;

export type ExtensionReason = keyof typeof REASONS;

export function v3Error(reason: ExtensionReason, routine: string, file: string, line: number, data?: string): QueuedError {
  return {
    code: 0x11000000 + REASONS[reason], library: 'X509 V3 routines', routine, reason, file: `../crypto/x509/${file}.c`, line,
    ...(data === undefined ? {} : { data }),
  };
}

export class ExtensionSyntaxError extends Error {
  constructor(readonly queue: readonly QueuedError[]) { super(queue[0]?.reason ?? 'extension'); }
}

export function refuseExtension(...queue: readonly QueuedError[]): never {
  throw new ExtensionSyntaxError(queue);
}

export interface ListItem {
  readonly name: string;
  readonly value: string | null;
  readonly section?: string;
}

export const itemData = ({ name, value }: ListItem): string => `name=${name}, value=${value ?? '<NULL>'}`;
export const locatedItemData = ({ section, name, value }: ListItem): string => `section:${section ?? '<NULL>'},name:${name},value:${value ?? '<NULL>'}`;

export function parseValueList(line: string): ListItem[] {
  const items: ListItem[] = [];
  const emptyName = (at: number): never => refuseExtension(v3Error('invalid empty name', 'X509V3_parse_list', 'v3_utl', at));
  const nullValue = (at: number): never => refuseExtension(v3Error('invalid null value', 'X509V3_parse_list', 'v3_utl', at));
  let name: string | null = null;
  let start = 0;
  for (let i = 0; i < line.length; i++) {
    const piece = (): string => line.slice(start, i).trim();
    if (name === null && line[i] === ':') {
      name = piece();
      if (name === '') return emptyName(340);
      start = i + 1;
    } else if (line[i] === ',') {
      const text = piece();
      if (text === '') return name === null ? emptyName(349) : nullValue(362);
      items.push(name === null ? { name: text, value: null } : { name, value: text });
      name = null;
      start = i + 1;
    }
  }
  const last = line.slice(start).trim();
  if (last === '') return name === null ? emptyName(383) : nullValue(376);
  items.push(name === null ? { name: last, value: null } : { name, value: last });
  return items;
}

export function sectionItems(config: ConfigFile, section: string): ListItem[] | null {
  return config.sections.get(section)?.map(([name, value]) => ({ name, value, section })) ?? null;
}

export function nameIs(name: string, expected: string): boolean {
  return name === expected || name.startsWith(`${expected}.`);
}

export const UNKNOWN_OBJECT_NAME: QueuedError = {
  code: 0x04000067, library: 'object identifier routines', routine: 'OBJ_txt2obj', reason: 'unknown object name',
  file: '../crypto/objects/obj_dat.c', line: 376,
};

export function objectNamed(text: string, refusal: QueuedError): string {
  const found = objectByText(text);
  if (found === undefined) return refuseExtension(...(/^\d/.test(text) ? [] : [UNKNOWN_OBJECT_NAME]), refusal);
  return found.oid;
}

export function booleanOf(item: ListItem): boolean {
  if (item.value !== null && /^(TRUE|true|Y|y|YES|yes)$/.test(item.value)) return true;
  if (item.value !== null && /^(FALSE|false|N|n|NO|no)$/.test(item.value)) return false;
  return refuseExtension(v3Error('invalid boolean string', 'X509V3_get_value_bool', 'v3_utl', 289, itemData(item)));
}

export function integerOf(value: string | null, data?: string): bigint {
  if (value === null) return refuseExtension(v3Error('invalid null value', 's2i_ASN1_INTEGER', 'v3_utl', 202, data));
  const [, sign, hex, decimal] = /^(-?)(?:0[xX]([0-9a-fA-F]+)|(\d+))$/.exec(value) ?? [];
  if (hex === undefined && decimal === undefined) return refuseExtension(v3Error('bn dec2bn error', 's2i_ASN1_INTEGER', 'v3_utl', 231, data));
  const magnitude = hex !== undefined ? BigInt(`0x${hex}`) : BigInt(decimal);
  return sign === '-' ? -magnitude : magnitude;
}

export function hexadecimalBytes(value: string): Uint8Array {
  const digits = value.replace(/:/g, '');
  const refusal = (code: number, routine: string, reason: string, line: number): never => refuseExtension({
    code: 0x07800000 + code, library: 'common libcrypto routines', routine, reason, file: '../crypto/o_str.c', line,
  });
  if (value.length < 2) return refusal(0x79, 'ossl_hexstr2buf_sep', 'hex string too short', 192);
  if (/[^0-9a-fA-F]/.test(digits)) return refusal(0x66, 'hexstr2buf_sep', 'illegal hex digit', 157);
  if (digits.length % 2 === 1) return refusal(0x67, 'hexstr2buf_sep', 'odd number of digits', 151);
  return hexToBytes(digits.toLowerCase());
}

const invalidFieldName = (name: string): QueuedError => ({
  code: 0x05800077, library: 'x509 certificate routines', routine: 'X509_NAME_ENTRY_create_by_txt', reason: 'invalid field name',
  file: '../crypto/x509/x509name.c', line: 252, data: `name=${name}`,
});

export function nameAttributes(items: readonly ListItem[]): NameAttribute[] {
  return items.map(({ name, value }) => {
    const written = name.replace(/^[^.:,]*[.:,](?=.)/, '');
    const joined = written.startsWith('+');
    const field = joined ? written.slice(1) : written;
    const type = attributeTypeNamed(field);
    if (type === undefined) return refuseExtension(invalidFieldName(field));
    return { type, value: value ?? '', ...(joined ? { joined } : {}) };
  });
}

const queued = <T>(build: () => T, wrapped: QueuedError): T => {
  try { return build(); } catch (error) {
    if (error instanceof ExtensionSyntaxError || error instanceof Asn1GenerationError) return refuseExtension(...error.queue, wrapped);
    throw error;
  }
};

function directoryName(section: string, config: ConfigFile): Uint8Array {
  const refusal = v3Error('dirname error', 'a2i_GENERAL_NAME', 'v3_san', 564);
  const items = sectionItems(config, section);
  if (items === null) return refuseExtension(v3Error('section not found', 'do_dirname', 'v3_san', 676, `section=${section}`), refusal);
  return queued(() => der.explicit(4, encodeName(renderDistinguishedName(nameAttributes(items)))), refusal);
}

function otherName(value: string, config: ConfigFile): Uint8Array {
  const refusal = v3Error('othername error', 'a2i_GENERAL_NAME', 'v3_san', 571);
  const separator = value.indexOf(';');
  if (separator < 0) return refuseExtension(refusal);
  const content = queued(() => generateAsn1(value.slice(separator + 1), config), refusal);
  const type = objectByText(value.slice(0, separator));
  if (type === undefined) return refuseExtension(UNKNOWN_OBJECT_NAME, refusal);
  return der.implicit(0, concatBytes([der.oid(type.oid), der.explicit(0, content)]), true);
}

function addressName(value: string, constraint: boolean): Uint8Array {
  const parts = constraint ? value.split('/') : [value];
  const bytes = parts.map(addressBytes);
  const valid = bytes.every((part) => part !== null) && (!constraint || (bytes.length === 2 && bytes[0]!.length === bytes[1]!.length));
  return valid ? der.implicit(7, concatBytes(bytes as Uint8Array[])) : refuseExtension(v3Error('bad ip address', 'a2i_GENERAL_NAME', 'v3_san', 556, `value=${value}`));
}

export function generalName({ name, value }: ListItem, config: ConfigFile, constraint = false): Uint8Array {
  if (value === null) return refuseExtension(v3Error('missing value', 'v2i_GENERAL_NAME_ex', 'v3_san', 611));
  if (nameIs(name, 'email')) return der.implicit(1, utf8ToBytes(value));
  if (nameIs(name, 'URI')) return der.implicit(6, utf8ToBytes(value));
  if (nameIs(name, 'DNS')) return der.implicit(2, utf8ToBytes(value));
  if (nameIs(name, 'RID')) {
    const oid = objectNamed(value, v3Error('bad object', 'a2i_GENERAL_NAME', 'v3_san', 542, `value=${value}`));
    return der.implicit(8, der.oid(oid).slice(2));
  }
  if (nameIs(name, 'IP')) return addressName(value, constraint);
  if (nameIs(name, 'dirName')) return directoryName(value, config);
  if (nameIs(name, 'otherName')) return otherName(value, config);
  return refuseExtension(v3Error('unsupported option', 'v2i_GENERAL_NAME_ex', 'v3_san', 630, `name=${name}`));
}

export function namedGeneralNames(reference: string, config: ConfigFile): Uint8Array[] {
  const missing = v3Error('section not found', 'gnames_from_sectname', 'v3_crld', 56);
  const items = reference.startsWith('@') ? sectionItems(config, reference.slice(1)) : queued(() => parseValueList(reference), missing);
  return items === null ? refuseExtension(missing) : items.map((item) => generalName(item, config));
}

export const bitString = (bits: readonly number[]): Uint8Array => {
  if (bits.length === 0) return der.bitString(new Uint8Array(0));
  const highest = Math.max(...bits);
  const bytes = new Uint8Array((highest >> 3) + 1);
  for (const bit of bits) bytes[bit >> 3] |= 0x80 >> (bit & 7);
  return der.bitString(bytes, 7 - (highest & 7));
};

export const VISIBLE_STRING = 0x1a;
export const BMP_STRING = 0x1e;
export const taggedText = (tag: number, text: string): Uint8Array => der.tagged(tag, utf8ToBytes(text));
export const ia5Text = (text: string): Uint8Array => taggedText(TAG.IA5_STRING, text);
