import { binaryStringToBytes, bytesToFileText, bytesToHex, utf8ToBytes } from '@/crypto/encoding';
import { children, oidValue, type DerNode } from './Asn1';
import { asn1TagName } from './asn1TagNames';
import { objectByIdentifier, objectLongName, objectShortName } from './objectIdentifiers';

export type NameSeparator = 'none' | 'comma-plus' | 'comma-plus-space' | 'semicolon-plus-space' | 'multiline';
export type FieldNaming = 'short' | 'long' | 'none' | 'oid';

export interface NamePrintingStyle {
  readonly escape2253: boolean;
  readonly escape2254: boolean;
  readonly escapeControl: boolean;
  readonly escapeHighBit: boolean;
  readonly quote: boolean;
  readonly utf8: boolean;
  readonly ignoreType: boolean;
  readonly showType: boolean;
  readonly dumpAll: boolean;
  readonly dumpNonStrings: boolean;
  readonly dumpDer: boolean;
  readonly dumpUnknownFields: boolean;
  readonly reversed: boolean;
  readonly aligned: boolean;
  readonly spacedEquals: boolean;
  readonly separator: NameSeparator;
  readonly naming: FieldNaming;
}

export const COMPATIBLE_NAME: NamePrintingStyle = {
  escape2253: false, escape2254: false, escapeControl: false, escapeHighBit: false, quote: false, utf8: false, ignoreType: false, showType: false,
  dumpAll: false, dumpNonStrings: false, dumpDer: false, dumpUnknownFields: false, reversed: false, aligned: false, spacedEquals: false,
  separator: 'none', naming: 'short',
};

const RFC2253_STRING: NamePrintingStyle = {
  ...COMPATIBLE_NAME, escape2253: true, escapeControl: true, escapeHighBit: true, utf8: true, dumpNonStrings: true, dumpDer: true,
};

export const RFC2253_NAME: NamePrintingStyle = { ...RFC2253_STRING, separator: 'comma-plus', reversed: true, dumpUnknownFields: true };
export const ONE_LINE_NAME: NamePrintingStyle = { ...RFC2253_STRING, quote: true, separator: 'comma-plus-space', spacedEquals: true };
export const MULTILINE_NAME: NamePrintingStyle = {
  ...COMPATIBLE_NAME, escapeControl: true, escapeHighBit: true, separator: 'multiline', spacedEquals: true, naming: 'long', aligned: true,
};

const CHARACTER_WIDTHS: Readonly<Record<number, 0 | 1 | 2 | 4>> = {
  0x0c: 0, 0x12: 1, 0x13: 1, 0x14: 1, 0x16: 1, 0x17: 1, 0x18: 1, 0x1a: 1, 0x1c: 4, 0x1e: 2,
};

const SEPARATORS: Readonly<Record<NameSeparator, readonly [string, string]>> = {
  none: [', ', ' + '], 'comma-plus': [',', '+'], 'comma-plus-space': [', ', ' + '], 'semicolon-plus-space': ['; ', ' + '], multiline: ['\n', ' + '],
};

const LONG_NAME_WIDTH = 25;
const SHORT_NAME_WIDTH = 10;

const upperHex = (value: number, digits: number): string => value.toString(16).toUpperCase().padStart(digits, '0');

function codePoints(content: Uint8Array, width: 0 | 1 | 2 | 4): number[] {
  if (width === 0) return Array.from(bytesToUtf8Lenient(content), (character) => character.codePointAt(0) ?? 0);
  if (width === 1) return Array.from(content);
  const points: number[] = [];
  for (let at = 0; at + width <= content.length; at += width) {
    points.push(content.slice(at, at + width).reduce((value, byte) => value * 256 + byte, 0));
  }
  return points;
}

function bytesToUtf8Lenient(content: Uint8Array): string {
  return new TextDecoder('utf-8').decode(content);
}

interface EscapedCharacter { readonly text: string; readonly wantsQuotes: boolean }

function escapedCharacter(value: number, style: NamePrintingStyle, first: boolean, last: boolean): EscapedCharacter {
  const plain = (text: string): EscapedCharacter => ({ text, wantsQuotes: false });
  if (value > 0xffff) return plain(`\\W${upperHex(value, 8)}`);
  if (value > 0xff) return plain(`\\U${upperHex(value, 4)}`);
  const raw = String.fromCharCode(value);
  if (value > 0x7f) return plain(style.escapeHighBit ? `\\${upperHex(value, 2)}` : raw);
  const character = String.fromCharCode(value);
  const quotable = style.escape2253 && (',+;<>'.includes(character) || (first && (character === ' ' || character === '#')) || (last && character === ' '));
  if (quotable) return style.quote ? { text: character, wantsQuotes: true } : plain(`\\${character}`);
  if (style.escape2253 && (character === '"' || character === '\\')) return plain(`\\${character}`);
  const isControl = value < 0x20 || value === 0x7f;
  if ((style.escapeControl && isControl) || (style.escape2254 && '\0()*\\'.includes(character))) return plain(`\\${upperHex(value, 2)}`);
  const escapesAnything = style.escape2253 || style.escape2254 || style.escapeControl || style.escapeHighBit || style.quote;
  return plain(character === '\\' && escapesAnything ? '\\\\' : character);
}

export function printedString(node: DerNode, style: NamePrintingStyle): string {
  const typeName = style.showType ? `${asn1TagName(node.tag & 0x1f)}:` : '';
  const known = CHARACTER_WIDTHS[node.tag];
  if (style.dumpAll || (known === undefined && !style.ignoreType && style.dumpNonStrings)) {
    return `${typeName}#${bytesToHex(style.dumpDer ? node.raw : node.content).toUpperCase()}`;
  }
  const width = style.ignoreType ? 1 : known ?? 1;
  const points = codePoints(node.content, style.utf8 && width === 0 ? 1 : width);
  const units = style.utf8 && width !== 0
    ? points.map((point) => Array.from(utf8ToBytes(String.fromCodePoint(point)))) : points.map((point) => [point]);
  let wantsQuotes = false;
  let text = '';
  units.forEach((unit, index) => unit.forEach((value) => {
    const escaped = escapedCharacter(value, style, index === 0, index === units.length - 1);
    wantsQuotes ||= escaped.wantsQuotes;
    text += escaped.text;
  }));
  const shown = bytesToFileText(binaryStringToBytes(text));
  return `${typeName}${wantsQuotes ? `"${shown}"` : shown}`;
}

function fieldName(oid: string, style: NamePrintingStyle): string {
  if (style.naming === 'none') return '';
  const equals = style.spacedEquals ? ' = ' : '=';
  if (style.naming === 'oid' || objectByIdentifier(oid) === undefined) return `${oid}${equals}`;
  const name = style.naming === 'long' ? objectLongName(oid) : objectShortName(oid);
  return `${style.aligned ? name.padEnd(style.naming === 'long' ? LONG_NAME_WIDTH : SHORT_NAME_WIDTH) : name}${equals}`;
}

function compatibleValue(value: DerNode): string {
  const wide = value.tag === 0x1e || (value.tag === 0x1c);
  const bytes = wide ? value.content.filter((byte) => byte !== 0) : value.content;
  return Array.from(bytes, (byte) => (byte < 0x20 || byte > 0x7e ? `\\x${upperHex(byte, 2)}` : String.fromCharCode(byte))).join('');
}

export function compatibleName(name: DerNode): string {
  return children(name).map((rdn) => children(rdn).map((pair, index) => {
    const [oid, value] = children(pair);
    return `${index === 0 ? '/' : '+'}${objectShortName(oidValue(oid))}=${compatibleValue(value)}`;
  }).join('')).join('');
}

export function isCompatibleStyle(style: NamePrintingStyle): boolean {
  return (Object.keys(COMPATIBLE_NAME) as (keyof NamePrintingStyle)[]).every((key) => style[key] === COMPATIBLE_NAME[key]);
}

export function printedName(name: DerNode, style: NamePrintingStyle, indent = 0): string {
  const [betweenNames, betweenValues] = SEPARATORS[style.separator];
  const ordered = style.reversed ? [...children(name)].reverse() : children(name);
  const pad = ' '.repeat(style.separator === 'multiline' ? indent : 0);
  return ' '.repeat(indent) + ordered.map((rdn) => {
    const pairs = style.reversed ? [...children(rdn)].reverse() : children(rdn);
    return pairs.map((pair) => {
      const [oidNode, value] = children(pair);
      const oid = oidValue(oidNode);
      const unknown = style.dumpUnknownFields && objectByIdentifier(oid) === undefined;
      return `${fieldName(oid, style)}${printedString(value, unknown ? { ...style, dumpAll: true } : style)}`;
    }).join(betweenValues);
  }).join(`${betweenNames}${pad}`);
}

export function commaSeparatedName(name: DerNode): string {
  return compatibleName(name).slice(1).split(/\/(?=[A-Z][A-Z]?=)/).join(', ');
}

export function embeddedName(name: DerNode, style: NamePrintingStyle, multilineIndent = 0): string {
  if (isCompatibleStyle(style)) return commaSeparatedName(name);
  return style.separator === 'multiline' && multilineIndent > 0 ? `\n${printedName(name, style, multilineIndent)}` : printedName(name, style);
}

export function titledName(title: string, name: DerNode, style: NamePrintingStyle): string {
  if (isCompatibleStyle(style)) return `${title}${compatibleName(name)}\n`;
  return style.separator === 'multiline' ? `${title}\n${printedName(name, style, 4)}\n` : `${title}${printedName(name, style)}\n`;
}

const OPTION_STYLES: Readonly<Record<string, (on: boolean) => Partial<NamePrintingStyle>>> = {
  esc_2253: (on) => ({ escape2253: on }), esc_2254: (on) => ({ escape2254: on }), esc_ctrl: (on) => ({ escapeControl: on }),
  esc_msb: (on) => ({ escapeHighBit: on }), use_quote: (on) => ({ quote: on }), utf8: (on) => ({ utf8: on }), ignore_type: (on) => ({ ignoreType: on }),
  show_type: (on) => ({ showType: on }), dump_all: (on) => ({ dumpAll: on }), dump_nostr: (on) => ({ dumpNonStrings: on }), dump_der: (on) => ({ dumpDer: on }),
  compat: () => COMPATIBLE_NAME, sep_comma_plus: (on) => ({ separator: on ? 'comma-plus' : 'none' }),
  sep_comma_plus_space: (on) => ({ separator: on ? 'comma-plus-space' : 'none' }),
  sep_semi_plus_space: (on) => ({ separator: on ? 'semicolon-plus-space' : 'none' }), sep_multiline: (on) => ({ separator: on ? 'multiline' : 'none' }),
  dn_rev: (on) => ({ reversed: on }), nofname: (on) => ({ naming: on ? 'none' : 'short' }), sname: () => ({ naming: 'short' }),
  lname: (on) => ({ naming: on ? 'long' : 'short' }), align: (on) => ({ aligned: on }), oid: (on) => ({ naming: on ? 'oid' : 'short' }),
  space_eq: (on) => ({ spacedEquals: on }), dump_unknown: (on) => ({ dumpUnknownFields: on }), rfc2253: (on) => (on ? RFC2253_NAME : COMPATIBLE_NAME),
  oneline: (on) => (on ? ONE_LINE_NAME : COMPATIBLE_NAME), multiline: (on) => (on ? MULTILINE_NAME : COMPATIBLE_NAME),
  ca_default: (on) => (on ? MULTILINE_NAME : COMPATIBLE_NAME),
};

export function nameStyleFrom(options: readonly string[]): NamePrintingStyle | null {
  if (options.length === 0) return ONE_LINE_NAME;
  let style = COMPATIBLE_NAME;
  for (const word of options.flatMap((option) => option.split(',')).map((part) => part.trim())) {
    const change = OPTION_STYLES[word.replace(/^[-+]/, '').toLowerCase()];
    if (change === undefined) return null;
    style = { ...style, ...change(!word.startsWith('-')) };
  }
  return !isCompatibleStyle(style) && style.separator === 'none' ? { ...style, separator: 'comma-plus-space' } : style;
}
