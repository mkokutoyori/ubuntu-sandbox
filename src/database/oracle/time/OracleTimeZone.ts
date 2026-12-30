import { ORACLE_ERRORS } from '../OracleConfig';
import { oracleFailure } from '../OracleFailure';
import { TimeZone } from '@/network/core/time/TimeZone';
import { offsetMinutesAt } from '@/network/core/time/TimeZoneRegistry';

export type OracleTimeZoneSpec =
  | { readonly kind: 'region'; readonly zone: TimeZone }
  | { readonly kind: 'offset'; readonly minutes: number };

const OFFSET = /^([+-])(\d{1,2}):(\d{2})$/;
const LARGEST_ZONE_HOUR = 15;
const LARGEST_ZONE_MINUTES = LARGEST_ZONE_HOUR * 60;

export const UTC_SPEC: OracleTimeZoneSpec = Object.freeze({ kind: 'offset', minutes: 0 });

export function parseOracleTimeZone(raw: string): OracleTimeZoneSpec | null {
  const value = raw.trim().replace(/^'|'$/g, '').trim();
  if (value.length === 0) return null;

  const offset = OFFSET.exec(value);
  if (offset) {
    const hours = Number.parseInt(offset[2], 10);
    const minutes = Number.parseInt(offset[3], 10);
    if (hours > LARGEST_ZONE_HOUR || minutes > 59) return null;
    const total = hours * 60 + minutes;
    return { kind: 'offset', minutes: offset[1] === '-' ? -total : total };
  }

  const zone = TimeZone.parse(value);
  return zone === null ? null : { kind: 'region', zone };
}

export function timeZoneRefusal(raw: string): string {
  const offset = OFFSET.exec(raw.trim().replace(/^'|'$/g, '').trim());
  if (offset === null) return ORACLE_ERRORS.ORA_01882;
  return Number(offset[2]) > LARGEST_ZONE_HOUR ? ORACLE_ERRORS.ORA_01874 : ORACLE_ERRORS.ORA_01875;
}

export function parseNamedTimeZone(raw: string): OracleTimeZoneSpec {
  const spec = parseOracleTimeZone(raw);
  if (spec === null) throw oracleFailure(timeZoneRefusal(raw));
  if (spec.kind === 'offset' && spec.minutes > LARGEST_ZONE_MINUTES) throw oracleFailure(ORACLE_ERRORS.ORA_01875);
  return spec;
}

export function oracleZoneLabel(spec: OracleTimeZoneSpec): string {
  if (spec.kind === 'region') return spec.zone.name;
  return formatOracleOffset(spec.minutes);
}

export function formatOracleOffset(minutes: number): string {
  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

export function oracleOffsetMinutes(spec: OracleTimeZoneSpec, atMs: number): number {
  return spec.kind === 'offset' ? spec.minutes : offsetMinutesAt(spec.zone, atMs);
}

function shifted(atMs: number, offsetMin: number): Date {
  return new Date(atMs + offsetMin * 60_000);
}

export function oracleDateText(atMs: number, offsetMin: number): string {
  return shifted(atMs, offsetMin).toISOString().slice(0, 19).replace('T', ' ');
}

export const MAX_FRACTIONAL_PRECISION = 9;
const DEFAULT_FRACTIONAL_PRECISION = 6;
const MILLISECOND_DIGITS = 3;
const MS_PER_SECOND = 1_000;

export function withFractionalPrecision(timestamp: string, digits = DEFAULT_FRACTIONAL_PRECISION): string {
  const [, second, fraction = '', zone] = /^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)(?:\.(\d+))?(.*)$/.exec(timestamp) ?? [];
  if (second === undefined || fraction.length <= digits) return timestamp;
  const rounded = Number(fraction.slice(0, digits)) + (fraction[digits] >= '5' ? 1 : 0);
  const carried = rounded === 10 ** digits;
  const kept = digits === 0 || carried ? '' : String(rounded).padStart(digits, '0');
  const wall = carried ? oracleDateText(Date.parse(`${second.replace(' ', 'T')}Z`) + MS_PER_SECOND, 0) : second;
  return `${wall}.${kept.padEnd(MILLISECOND_DIGITS, '0')}${zone}`;
}

export function oracleTimestampText(atMs: number, offsetMin: number): string {
  const stamp = shifted(atMs, offsetMin).toISOString().slice(0, 23).replace('T', ' ');
  return `${stamp} ${formatOracleOffset(offsetMin)}`;
}
