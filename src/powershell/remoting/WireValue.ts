import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import { declaredAs, psValueToString } from '@/powershell/runtime/PSExpansion';
import { PSChar, PSNumber, type NumericKind } from '@/powershell/runtime/semantics/PSNumber';
import { PSEnumValue } from '@/powershell/runtime/semantics/PSEnum';
import { asHashtable, isHashtable } from '@/powershell/runtime/PSHashtable';

type Members = ReadonlyArray<readonly [string, WireValue]>;

export type WireValue =
  | null | boolean | string | number
  | { readonly k: 'real'; readonly v: string }
  | { readonly k: 'number'; readonly kind: NumericKind; readonly v: string; readonly scale: number; readonly big: boolean }
  | { readonly k: 'char'; readonly v: number }
  | { readonly k: 'date'; readonly v: number }
  | { readonly k: 'list'; readonly v: readonly WireValue[] }
  | { readonly k: 'object'; readonly v: Members; readonly hidden: Members; readonly text?: string; readonly table: boolean };

const SERIALIZATION_DEPTH = 5;
const DESERIALIZED = 'Deserialized.';

function hiddenMembers(record: object): Members {
  const members: Array<readonly [string, WireValue]> = [];
  for (const name of Object.getOwnPropertyNames(record)) {
    const descriptor = Object.getOwnPropertyDescriptor(record, name);
    if (descriptor === undefined || descriptor.enumerable === true) continue;
    const value: unknown = descriptor.value;
    if (typeof value === 'string' || typeof value === 'boolean' || typeof value === 'number') members.push([name, value]);
  }
  return members;
}

function customText(record: object): string | undefined {
  const own = (record as { toString?: unknown }).toString;
  return typeof own === 'function' && own !== Object.prototype.toString ? psValueToString(record as PSValue) : undefined;
}

export function encodeWireValue(value: PSValue, depth = SERIALIZATION_DEPTH): WireValue {
  if (value === null || value === undefined || typeof value === 'function') return null;
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : { k: 'real', v: String(value) };
  if (value instanceof PSEnumValue) return value.toString();
  if (value instanceof PSChar) return { k: 'char', v: value.code };
  if (value instanceof PSNumber) return { k: 'number', kind: value.kind, v: String(value.value), scale: value.scale, big: typeof value.value === 'bigint' };
  if (value instanceof Date) return { k: 'date', v: value.getTime() };
  if (depth <= 0) return psValueToString(value);
  if (Array.isArray(value)) return { k: 'list', v: value.map(item => encodeWireValue(item, depth - 1)) };
  const record = value as Record<string, PSValue>;
  if (record.type === 'ScriptBlock') return psValueToString(value);
  const members = Object.keys(record)
    .filter(name => typeof record[name] !== 'function')
    .map((name): readonly [string, WireValue] => [name, encodeWireValue(record[name], depth - 1)]);
  const text = customText(record);
  return { k: 'object', v: members, hidden: hiddenMembers(record), table: isHashtable(value), ...(text === undefined ? {} : { text }) };
}

export function decodeWireValue(wire: WireValue): PSValue {
  if (wire === null || typeof wire !== 'object') return wire;
  if (wire.k === 'real') return Number(wire.v);
  if (wire.k === 'char') return new PSChar(wire.v) as unknown as PSValue;
  if (wire.k === 'number') return new PSNumber(wire.kind, wire.big ? BigInt(wire.v) : Number(wire.v), wire.scale) as unknown as PSValue;
  if (wire.k === 'date') return new Date(wire.v) as unknown as PSValue;
  if (wire.k === 'list') return wire.v.map(decodeWireValue);
  const record: Record<string, PSValue> = {};
  for (const [name, member] of wire.v) record[name] = decodeWireValue(member);
  for (const [name, member] of wire.hidden) {
    Object.defineProperty(record, name, { value: decodeWireValue(member), enumerable: false, configurable: true, writable: true });
  }
  if (wire.text !== undefined) {
    const text = wire.text;
    Object.defineProperty(record, 'toString', { value: () => text, enumerable: false, configurable: true, writable: true });
  }
  return wire.table ? asHashtable(record) : record;
}

export interface RemoteOrigin {
  readonly computerName: string;
  readonly runspaceId: string;
  readonly showComputerName: boolean;
}

export function markRemoteOrigin(value: PSValue, origin: RemoteOrigin): PSValue {
  const plain = value === null || typeof value !== 'object' || Array.isArray(value)
    || value instanceof Date || value instanceof PSNumber || value instanceof PSChar;
  if (plain) return value;
  if (isHashtable(value)) return value;
  const record = value as Record<string, PSValue>;
  const typeName = record.__type__;
  if (typeof typeName === 'string' && !typeName.startsWith(DESERIALIZED)) {
    declaredAs(record, `${DESERIALIZED}${typeName}`);
  }
  record.PSComputerName = origin.computerName;
  record.RunspaceId = origin.runspaceId;
  Object.defineProperty(record, 'PSShowComputerName', { value: origin.showComputerName, enumerable: false, configurable: true });
  return record;
}
