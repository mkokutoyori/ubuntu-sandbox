
import type { TimeZone } from '@/network/core/time/TimeZone';
import { offsetMinutesAt, utcMsForLocal } from '@/network/core/time/TimeZoneRegistry';
import { hostNowMs } from '../time/OracleHostClock';
import { oracleDateText } from '../time/OracleTimeZone';
import { readDateText, tokenizeDateInputFormat, type DateFormatSubject, type DateFormatToken, type DateTextLocale } from './dateFormatModel';

const pad = (n: number, width = 2): string => String(n).padStart(width, '0');

/**
 * RR century-rollover (Oracle's real default-year token, distinct from YY):
 * a 2-digit value 0-49 rolls forward a century if the current year's own
 * last 2 digits are 50-99, and a value 50-99 rolls back a century if the
 * current year's are 0-49 — otherwise both stay in the current century.
 */
function resolveRRYear(twoDigit: number): number {
  const currentYear = new Date(hostNowMs()).getUTCFullYear();
  const century = Math.floor(currentYear / 100) * 100;
  const currentYY = currentYear % 100;
  if (twoDigit <= 49) {
    return currentYY <= 49 ? century + twoDigit : century + 100 + twoDigit;
  }
  return currentYY <= 49 ? century - 100 + twoDigit : century + twoDigit;
}

export const DEFAULT_TIMESTAMP_FORMAT = 'DD-MON-RR HH.MI.SSXFF AM';
const WALL_TEXT = /^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?)?$/;
const INSTANT_TEXT = /^(\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?)\s*(Z|[+-]\d{2}:\d{2})$/;

export class WallDate extends Date {
  constructor(value: number | string, readonly fraction?: string) {
    super(value);
  }
}

function wallOfInstant(instantMs: number, offsetMinutes: number): WallDate {
  return new WallDate(instantMs + offsetMinutes * 60_000);
}

export function coerceDateValue(value: unknown, zone: TimeZone | null = null): WallDate | null {
  if (value instanceof WallDate) return new WallDate(value.getTime(), value.fraction);
  if (value instanceof Date) return wallOfInstant(value.getTime(), zone === null ? 0 : offsetMinutesAt(zone, value.getTime()));
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (WALL_TEXT.test(text)) {
    const ms = Date.parse(`${text.replace(' ', 'T')}${text.length === 10 ? 'T00:00:00' : ''}Z`);
    return Number.isNaN(ms) ? null : new WallDate(ms, fractionTextOf(text));
  }
  const instant = INSTANT_TEXT.exec(text);
  if (instant === null) return null;
  const designator = instant[2];
  const ms = Date.parse(`${instant[1].replace(' ', 'T')}${designator}`);
  if (Number.isNaN(ms)) return null;
  if (designator === 'Z') return wallOfInstant(ms, zone === null ? 0 : offsetMinutesAt(zone, ms));
  const sign = designator.startsWith('-') ? -1 : 1;
  return wallOfInstant(ms, sign * (Number(designator.slice(1, 3)) * 60 + Number(designator.slice(4, 6))));
}

export function isInstantText(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 20 && INSTANT_TEXT.test(value.trim());
}

export function wallLiteralText(text: string): string {
  const trimmed = text.trim();
  if (!WALL_TEXT.test(trimmed)) return text;
  return trimmed.length === 10 ? `${trimmed} 00:00:00` : trimmed;
}

export function instantMsOf(value: unknown, zone: TimeZone | null): number | null {
  if (value instanceof WallDate) return zone === null ? value.getTime() : utcMsForLocal(zone, value.getTime());
  if (value instanceof Date) return value.getTime();
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (WALL_TEXT.test(text)) {
    const wall = coerceDateValue(text);
    if (wall === null) return null;
    return zone === null ? wall.getTime() : utcMsForLocal(zone, wall.getTime());
  }
  const instant = INSTANT_TEXT.exec(text);
  if (instant === null) return null;
  const ms = Date.parse(`${instant[1].replace(' ', 'T')}${instant[2]}`);
  return Number.isNaN(ms) ? null : ms;
}

export function formatDateValue(d: Date): string {
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} `
    + `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

export function fractionTextOf(value: unknown): string | undefined {
  if (value instanceof WallDate) return value.fraction;
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  const wall = INSTANT_TEXT.exec(text)?.[1] ?? (WALL_TEXT.test(text) ? text : undefined);
  return wall === undefined ? undefined : /\.(\d+)$/.exec(wall)?.[1];
}

export function zoneTextOf(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const designator = INSTANT_TEXT.exec(value.trim())?.[2];
  return designator === 'Z' ? '+00:00' : designator;
}

export function wallTimestampOf(instantMs: number, zone: TimeZone | null): string {
  const second = Math.floor(instantMs / 1_000) * 1_000;
  return `${oracleDateText(second, zone === null ? 0 : offsetMinutesAt(zone, second))}.000`;
}

function readWallText(text: string, format: readonly DateFormatToken[], locale: DateTextLocale, subject: DateFormatSubject): { readonly wall: string; readonly zone: string } {
  const now = new Date(hostNowMs());
  const parsed = readDateText(text, format, { year: now.getUTCFullYear(), month: now.getUTCMonth() + 1, rrYear: resolveRRYear, ...locale }, subject);
  const wall = `${pad(parsed.year, 4)}-${pad(parsed.month)}-${pad(parsed.day)} ${pad(parsed.hour)}:${pad(parsed.minute)}:${pad(parsed.second)}`;
  return { wall: parsed.fraction === '' ? wall : `${wall}.${parsed.fraction}`, zone: parsed.zone };
}

export function parseDateText(text: string, format: readonly DateFormatToken[], locale: DateTextLocale = {}): string {
  return readWallText(text, format, locale, 'date').wall;
}

export function parseZonedTimestampText(text: string, format: string, locale: DateTextLocale = {}): { readonly wall: string; readonly zone: string } {
  return readWallText(text, tokenizeDateInputFormat(format, 'timestamp', true), locale, 'timestamp');
}

export function parseTimestampText(text: string, format: string, locale: DateTextLocale = {}): string {
  const { wall } = readWallText(text, tokenizeDateInputFormat(format, 'timestamp'), locale, 'timestamp');
  return wall.includes('.') ? wall : `${wall}.000`;
}
