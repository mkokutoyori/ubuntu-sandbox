import type { SystemdClock, TimestampStyle } from '../SystemdTime';
import { formatTimespan, formatTimestamp } from '../SystemdTime';
import type { PropertyDeclaration } from './PropertyTables';

export interface PropertyRows {
  readonly rows: readonly string[];
}

export interface PropertyText {
  readonly text: string;
  readonly shownOnlyWhenAsked?: boolean;
}

export const UNPRINTABLE_STRUCTURE = Symbol('unprintable structure');

export type PropertyValue = string | boolean | number | readonly string[] | PropertyRows | PropertyText | typeof UNPRINTABLE_STRUCTURE;

export interface PropertyRequest {
  readonly filter: readonly string[] | null;
  readonly showEmpty: boolean;
  readonly valueOnly: boolean;
  readonly timestampStyle: TimestampStyle;
  readonly clock: SystemdClock;
}

const UINT64_MAX_TEXT = '18446744073709551615';
const TIMESTAMP_NAMES: ReadonlySet<string> = new Set(['NextElapseUSecRealtime', 'LastTriggerUSec', 'TimeUSec', 'RTCTimeUSec']);
const UNSET_NAMES: ReadonlySet<string> = new Set([
  'CPUWeight', 'StartupCPUWeight', 'IOWeight', 'StartupIOWeight', 'CPUShares', 'StartupCPUShares', 'BlockIOWeight', 'StartupBlockIOWeight',
  'MemoryCurrent', 'TasksCurrent',
]);
const UNLIMITED_NAMES: ReadonlySet<string> = new Set([
  'DefaultMemoryLow', 'DefaultMemoryMin', 'MemoryLow', 'MemoryHigh', 'MemoryMax', 'MemorySwapMax', 'MemoryLimit', 'MemoryAvailable',
  'TasksMax', 'DefaultTasksMax',
]);
const COUNTER_NAMES: ReadonlySet<string> = new Set(['IPIngressBytes', 'IPIngressPackets', 'IPEgressBytes', 'IPEgressPackets']);
const NEEDS_QUOTES = /[\p{Cc}\s"\\`$*?['()<>|&;!]/u;

const CONTROL_ESCAPES: Readonly<Record<string, string>> = { '\x07': '\\a', '\b': '\\b', '\f': '\\f', '\n': '\\n', '\r': '\\r', '\t': '\\t', '\v': '\\v' };
const controlEscape = (character: string): string => CONTROL_ESCAPES[character] ?? `\\${character.charCodeAt(0).toString(8).padStart(3, '0')}`;

export function shellMaybeQuote(text: string): string {
  if (!NEEDS_QUOTES.test(text)) return text;
  return `"${text.replace(/["\\`$]/g, (character) => `\\${character}`).replace(/\p{Cc}/gu, controlEscape)}"`;
}

export const yesNo = (value: boolean): string => (value ? 'yes' : 'no');

export const timestampOrNotAvailable = (usec: number, { timestampStyle, clock }: Pick<PropertyRequest, 'timestampStyle' | 'clock'>): string => (
  formatTimestamp(usec, timestampStyle, clock) ?? 'n/a');

function unlimitedText(name: string): string {
  if (UNSET_NAMES.has(name) || name.endsWith('NSec')) return '[not set]';
  if (UNLIMITED_NAMES.has(name) || name.startsWith('Limit') || name.startsWith('DefaultLimit')) return 'infinity';
  return COUNTER_NAMES.has(name) ? '[no data]' : UINT64_MAX_TEXT;
}

function uint64Text(name: string, value: number, request: PropertyRequest): string {
  if (name.endsWith('Timestamp')) return timestampOrNotAvailable(value, request);
  if (TIMESTAMP_NAMES.has(name)) return formatTimestamp(value, 'pretty', request.clock) ?? '';
  if (name.includes('USec')) return formatTimespan(value, 0);
  return value === Infinity ? unlimitedText(name) : String(value);
}

function numberText(name: string, signature: string, value: number, request: PropertyRequest): string | null {
  switch (signature) {
    case 't': return uint64Text(name, value, request);
    case 'u':
      if (name.includes('UMask') || name.includes('Mode')) return value.toString(8).padStart(4, '0');
      return (name === 'UID' || name === 'GID') && value < 0 ? '[not set]' : String(value);
    case 'i':
      if (!name.endsWith('ActionExitStatus') || (value >= 0 && value <= 255)) return String(value);
      return request.showEmpty ? '[not set]' : null;
    case 'y': return null;
    default: return String(value);
  }
}

function booleanMatches(expected: string, value: boolean): boolean {
  return (value ? ['1', 'yes', 'y', 'true', 't', 'on'] : ['0', 'no', 'n', 'false', 'f', 'off']).includes(expected.toLowerCase());
}

function printed(name: string, text: string, request: PropertyRequest, expected: string | null): string[] {
  if (expected !== null && expected !== text) return [];
  if (!request.showEmpty && text === '') return [];
  return [request.valueOnly ? text : `${name}=${text}`];
}

function printOne({ name, signature }: PropertyDeclaration, value: PropertyValue, request: PropertyRequest, expected: string | null): string[] {
  if (value === UNPRINTABLE_STRUCTURE || signature === 'y') return request.showEmpty && expected === null ? [`${name}=[unprintable]`] : [];
  if (typeof value === 'string') return printed(name, value.includes('\n') ? '[unprintable]' : value, request, expected);
  if (typeof value === 'boolean') return expected !== null && !booleanMatches(expected, value) ? [] : printed(name, yesNo(value), request, null);
  if (typeof value === 'number') {
    const text = numberText(name, signature, value, request);
    return text === null ? [] : printed(name, text, request, expected);
  }
  if ('rows' in value) return value.rows.flatMap((row) => printed(name, row, request, expected));
  if ('text' in value) return value.shownOnlyWhenAsked && !request.showEmpty ? [] : printed(name, value.text, request, expected);
  return printed(name, value.map(shellMaybeQuote).join(' '), request, null);
}

function expectationFor(name: string, filter: readonly string[] | null): string | null | undefined {
  if (filter === null || filter.includes(name)) return null;
  const wanted = filter.find((entry) => entry.startsWith(`${name}=`));
  return wanted?.slice(name.length + 1);
}

export function printProperties(
  declarations: readonly PropertyDeclaration[], valueOf: (declaration: PropertyDeclaration) => PropertyValue, request: PropertyRequest,
): string[] {
  return declarations.flatMap((declaration) => {
    const expected = expectationFor(declaration.name, request.filter);
    return expected === undefined ? [] : printOne(declaration, valueOf(declaration), request, expected);
  });
}
