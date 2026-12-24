import { v, type SnmpValue } from '../types';
import { parseObjectIdentifier } from './NetSnmpOid';

export type VariableParse =
  | { readonly kind: 'value'; readonly value: SnmpValue }
  | { readonly kind: 'error'; readonly lines: readonly string[] };

const SPACE = /\s/;
const ULONG_MAX = (1n << 64n) - 1n;
const UNSUPPORTED_OPAQUE_TYPES = new Set(['U', 'I', 'F', 'D']);

function failure(variable: string, message: string, detail: string | null): VariableParse {
  return { kind: 'error', lines: [`${variable}: ${message}${detail === null ? '' : ` (${detail})`}`] };
}

function strtolDecimal(value: string): bigint | null {
  const trimmed = value.replace(/^\s+/, '');
  return /^[+-]?\d+$/.test(trimmed) ? BigInt(trimmed) : null;
}

function inetAddress(value: string): string | null {
  const parts = value.split('.');
  if (parts.length < 1 || parts.length > 4 || parts.some((part) => !/^\d+$/.test(part))) return null;
  const numbers = parts.map((part) => BigInt(part));
  const last = numbers[numbers.length - 1];
  const leading = numbers.slice(0, -1);
  if (leading.some((part) => part > 255n)) return null;
  if (last >= (1n << BigInt(8 * (5 - parts.length)))) return null;
  let address = last;
  leading.forEach((part, index) => { address |= part << BigInt(8 * (3 - index)); });
  return [24n, 16n, 8n, 0n].map((shift) => ((address >> shift) & 255n).toString()).join('.');
}

function hexToBinary(value: string): Uint8Array | null {
  const bytes: number[] = [];
  let cursor = /^0[xX]/.test(value) ? 2 : 0;
  while (cursor < value.length) {
    const pair = value.slice(cursor, cursor + 2);
    if (!/^[0-9a-fA-F]{2}$/.test(pair)) {
      if (value[cursor] === ' ') { cursor++; continue; }
      return null;
    }
    bytes.push(parseInt(pair, 16));
    cursor += 2;
  }
  return Uint8Array.from(bytes);
}

function decimalToBinary(value: string): Uint8Array | null {
  const bytes: number[] = [];
  let cursor = 0;
  while (cursor < value.length) {
    const char = value[cursor];
    if (SPACE.test(char) || char === '.') { cursor++; continue; }
    if (!/\d/.test(char)) return null;
    let end = cursor;
    while (end < value.length && /\d/.test(value[end])) end++;
    const number = Number(value.slice(cursor, end));
    if (number > 255) return null;
    bytes.push(number);
    cursor = end;
  }
  return Uint8Array.from(bytes);
}

function bitsToOctets(value: string): Uint8Array | null {
  const bits: number[] = [];
  for (const token of value.split(/[ ,\t]+/).filter((word) => word.length > 0)) {
    if (!/^(0[xX][0-9a-fA-F]+|0[0-7]*|[1-9]\d*)$/.test(token)) return null;
    bits.push(Number(BigInt(token.startsWith('0') && token.length > 1 && !/^0[xX]/.test(token) ? `0o${token.slice(1)}` : token)));
  }
  const length = bits.length === 0 ? 0 : Math.floor(Math.max(...bits) / 8) + 1;
  const octets = new Uint8Array(length);
  for (const bit of bits) octets[Math.floor(bit / 8)] |= 0x80 >> (bit % 8);
  return octets;
}

export function parseVariable(variable: string, type: string, value: string, mibSearchPath: string): VariableParse {
  switch (type) {
    case 'i': {
      if (value === '') return failure(variable, 'Bad value notation', value);
      const parsed = strtolDecimal(value);
      if (parsed === null) return failure(variable, 'Value out of range', value);
      return { kind: 'value', value: v('integer', Number(BigInt.asIntN(32, parsed))) };
    }
    case 'u':
    case '3':
    case 'c':
    case 't': {
      const parsed = strtolDecimal(value);
      if (value === '' || parsed === null) return failure(variable, 'Bad value notation', value);
      const unsigned = Number(BigInt.asUintN(32, parsed));
      return { kind: 'value', value: v(type === 'u' || type === '3' ? 'gauge32' : type === 'c' ? 'counter32' : 'timeticks', unsigned) };
    }
    case 'C': {
      const negative = value.startsWith('-');
      const digits = /^\d+/.exec(negative ? value.slice(1) : value)?.[0];
      if (digits === undefined) return failure(variable, 'Bad value notation', value);
      const magnitude = BigInt.asUintN(64, BigInt(digits));
      return { kind: 'value', value: v('counter64', (negative ? ULONG_MAX - magnitude + 1n : magnitude).toString()) };
    }
    case 'a': {
      const address = inetAddress(value);
      return address === null ? failure(variable, 'Bad value notation', value) : { kind: 'value', value: v('ipv4', address) };
    }
    case 'o': {
      const parsed = parseObjectIdentifier(value, mibSearchPath);
      if (parsed.kind === 'parsed') return { kind: 'value', value: v('object-id', parsed.oid) };
      const last = parsed.diagnostics[parsed.diagnostics.length - 1];
      const message = last.startsWith(`${value}: `) ? last.slice(value.length + 2) : last;
      return { kind: 'error', lines: [...parsed.diagnostics.slice(0, -1), `${variable}: ${message}`] };
    }
    case 's':
      return { kind: 'value', value: v('octet-string', new TextEncoder().encode(value)) };
    case 'x': {
      const bytes = hexToBinary(value);
      return bytes === null ? failure(variable, 'Bad value notation', value) : { kind: 'value', value: v('octet-string', bytes) };
    }
    case 'd': {
      const bytes = decimalToBinary(value);
      return bytes === null ? failure(variable, 'Bad value notation', value) : { kind: 'value', value: v('octet-string', bytes) };
    }
    case 'n':
      return { kind: 'value', value: v('null', null) };
    case 'b': {
      const octets = bitsToOctets(value);
      return octets === null ? failure(variable, 'Value out of range', value.split(/[ ,\t]+/).find((word) => !/^(0[xX][0-9a-fA-F]+|0[0-7]*|[1-9]\d*)$/.test(word)) ?? value) : { kind: 'value', value: v('octet-string', octets) };
    }
    default:
      if (UNSUPPORTED_OPAQUE_TYPES.has(type)) {
        return { kind: 'error', lines: [`${variable}: the Opaque type "${type}" is not simulated (no Opaque value in the SNMP model)`] };
      }
      return failure(variable, 'Bad variable type', `"${type}"`);
  }
}
