import type { JsonValue } from '../../journal/JournalOutput';
import { jsonString } from '../../journal/JournalOutput';
import { parseBoolean } from '../ConfigFiles';
import type { SystemdPalette } from '../SystemdColors';
import { cEscaped } from '../UnitText';
import { elementLength, elementsOf, isStructure, membersOf } from './BusSignature';

export interface BusVariant {
  readonly signature: string;
  readonly value: BusValue;
}

export type BusValue = string | number | bigint | boolean | BusVariant | readonly BusValue[];

export interface BusMessage {
  readonly signature: string;
  readonly values: readonly BusValue[];
}

export const EMPTY_MESSAGE: BusMessage = { signature: '', values: [] };
export const message = (signature: string, ...values: readonly BusValue[]): BusMessage => ({ signature, values });

const UINT64_MAX = 18_446_744_073_709_551_615n;
const INTEGER_RANGES: Readonly<Record<string, readonly [lowest: bigint, highest: bigint, described: string]>> = {
  y: [0n, 255n, 'byte (unsigned 8bit integer)'], n: [-32_768n, 32_767n, 'signed 16bit integer'], q: [0n, 65_535n, 'unsigned 16bit integer'],
  i: [-2_147_483_648n, 2_147_483_647n, 'signed 32bit integer'], u: [0n, 4_294_967_295n, 'unsigned 32bit integer'],
  x: [-9_223_372_036_854_775_808n, 9_223_372_036_854_775_807n, 'signed 64bit integer'], t: [0n, UINT64_MAX, 'unsigned 64bit integer'],
};
const TYPE_NAMES: Readonly<Record<string, string>> = {
  y: 'BYTE', b: 'BOOLEAN', n: 'INT16', q: 'UINT16', i: 'INT32', u: 'UINT32', x: 'INT64', t: 'UINT64', d: 'DOUBLE', s: 'STRING', o: 'OBJECT_PATH', g: 'SIGNATURE', h: 'UNIX_FD',
};

const isText = (type: string): boolean => type === 's' || type === 'o' || type === 'g';
const wrapped = (value: number, type: string): string => (value < 0 && (type === 'u' || type === 't') ? String(INTEGER_RANGES[type][1] + 1n + BigInt(value)) : String(value));

function numberText(value: BusValue, type: string): string {
  if (typeof value === 'bigint') return String(value);
  const number = value as number;
  return number === Infinity ? String(UINT64_MAX) : type === 'd' ? String(number) : wrapped(Math.trunc(number), type);
}

export function commandLineWords(signature: string, values: readonly BusValue[]): string[] {
  return elementsOf(signature).flatMap((type, index): string[] => {
    const value = values[index];
    if (type === 'v') {
      const { signature: inner, value: held } = value as BusVariant;
      return [inner, ...commandLineWords(inner, [held])];
    }
    if (type.startsWith('a')) {
      const items = value as readonly BusValue[];
      return [String(items.length), ...items.flatMap((item) => commandLineWords(type.slice(1), [item]))];
    }
    if (isStructure(type)) return commandLineWords(type.slice(1, -1), value as readonly BusValue[]);
    if (type === 'b') return [String(value)];
    return [isText(type) ? `"${cEscaped(value as string)}"` : numberText(value, type)];
  });
}

const quoted = (text: string): string => jsonString(new TextEncoder().encode(text));

export function jsonOf(type: string, value: BusValue): JsonValue {
  if (type === 'v') {
    const variant = value as BusVariant;
    return { object: [['type', quoted(variant.signature)], ['data', jsonOf(variant.signature, variant.value)]] };
  }
  if (type.startsWith('a{')) {
    const [key, held] = membersOf(type.slice(1));
    return { object: (value as readonly (readonly BusValue[])[]).map(([name, item]): [string, JsonValue] => [key === 's' ? name as string : numberText(name, key), jsonOf(held, item)]) };
  }
  if (type.startsWith('a')) return (value as readonly BusValue[]).map((item) => jsonOf(type.slice(1), item));
  if (isStructure(type)) return membersOf(type).map((member, index) => jsonOf(member, (value as readonly BusValue[])[index]));
  if (type === 'b') return String(value);
  return isText(type) ? quoted(value as string) : numberText(value, type);
}

export const messageJson = ({ signature, values }: BusMessage): JsonValue => ({
  object: [['type', quoted(signature)], ['data', elementsOf(signature).map((type, index) => jsonOf(type, values[index]))]],
});

export function dumpLines(signature: string, values: readonly BusValue[], palette: SystemdPalette, level: number): string[] {
  const indent = ' '.repeat(level * 8);
  const block = (name: string, contents: string, inner: string[]): string[] => [`${indent}${name} "${contents}" {`, ...inner, `${indent}};`];
  return elementsOf(signature).flatMap((type, index): string[] => {
    const value = values[index];
    if (type === 'v') {
      const variant = value as BusVariant;
      return block('VARIANT', variant.signature, dumpLines(variant.signature, [variant.value], palette, level + 1));
    }
    if (type.startsWith('a')) {
      const element = type.slice(1);
      return block('ARRAY', element, (value as readonly BusValue[]).flatMap((item) => dumpLines(element, [item], palette, level + 1)));
    }
    if (isStructure(type)) return block(type.startsWith('(') ? 'STRUCT' : 'DICT_ENTRY', type.slice(1, -1), dumpLines(type.slice(1, -1), value as readonly BusValue[], palette, level + 1));
    const shown = type === 'b' || isText(type) ? String(value) : numberText(value, type);
    const mark = isText(type) ? '"' : '';
    return [`${indent}${TYPE_NAMES[type]} ${mark}${palette.highlight}${shown}${palette.normal}${mark};`];
  });
}

export class BusArgumentError extends Error {}

const refuse = (text: string): never => { throw new BusArgumentError(text); };

function parsedInteger(word: string, type: string): number | bigint {
  const [lowest, highest, described] = INTEGER_RANGES[type];
  if (!/^[+-]?(\d+|0x[0-9a-f]+)$/i.test(word)) return refuse(`Failed to parse '${word}' as ${described}: Invalid argument`);
  const negative = word.startsWith('-');
  const magnitude = BigInt(word.replace(/^[+-]/, ''));
  const value = negative ? -magnitude : magnitude;
  if (value < lowest || value > highest) return refuse(`Failed to parse '${word}' as ${described}: Numerical result out of range`);
  return type === 'x' || type === 't' ? value : Number(value);
}

export function valuesFromWords(signature: string, words: readonly string[]): { readonly values: BusValue[]; readonly rest: readonly string[] } {
  const values: BusValue[] = [];
  let rest = words;
  for (let at = 0; at < signature.length;) {
    const [word] = rest;
    if (word === undefined) return refuse('Too few parameters for signature.');
    const length = elementLength(signature, at);
    const type = length === null ? signature[at] : signature.slice(at, at + length);
    if (type.startsWith('a')) {
      if (!/^\d+$/.test(word)) return refuse(`Failed to parse '${word}' number of array entries: Invalid argument`);
      if (length === null) return refuse('Invalid array signature: Invalid argument');
      const items: BusValue[] = [];
      rest = rest.slice(1);
      for (let index = 0; index < Number(word); index++) {
        const read = valuesFromWords(type.slice(1), rest);
        items.push(read.values[0]);
        rest = read.rest;
      }
      values.push(items);
    } else if (type === 'v') {
      if (elementLength(word) !== word.length) return refuse('Failed to create bus message: Invalid argument');
      const read = valuesFromWords(word, rest.slice(1));
      values.push({ signature: word, value: read.values[0] });
      rest = read.rest;
    } else if (type.startsWith('(') || type.startsWith('{')) {
      if (length === null) return refuse('Invalid struct/dict entry signature: Invalid argument');
      const read = valuesFromWords(type.slice(1, -1), rest);
      values.push(read.values);
      rest = read.rest;
    } else {
      values.push(basicFromWord(type, word));
      rest = rest.slice(1);
    }
    at += length ?? 1;
  }
  return { values, rest };
}

const OBJECT_PATH = /^\/$|^(\/[A-Za-z0-9_]+)+$/;
export const isObjectPath = (path: string): boolean => OBJECT_PATH.test(path);

function basicFromWord(type: string, word: string): BusValue {
  if (type === 'b') return parseBoolean(word) ?? refuse(`Failed to parse '${word}' as boolean: Invalid argument`);
  if (INTEGER_RANGES[type] !== undefined) return parsedInteger(word, type);
  if (type === 'd') return word.trim() !== '' && Number.isFinite(Number(word)) ? Number(word) : refuse(`Failed to parse '${word}' as double precision floating point: Invalid argument`);
  if (type === 'h') return refuse('UNIX file descriptor not supported as type.');
  if (type === 'o' && !isObjectPath(word)) return refuse('Failed to create bus message: Invalid argument');
  return isText(type) ? word : refuse(`Unknown signature type ${type}.`);
}
