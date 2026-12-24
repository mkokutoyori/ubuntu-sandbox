import { civilUtcMs } from './CivilUtc';
import { TimeZone } from './TimeZone';

export interface LocalParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
  readonly weekday: number;
}

const WEEKDAYS: Record<string, number> = {
  Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6,
};

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(zone: TimeZone): Intl.DateTimeFormat {
  const known = formatters.get(zone.name);
  if (known) return known;

  const created = new Intl.DateTimeFormat('en-US', {
    timeZone: zone.name, hour12: false, weekday: 'short',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  formatters.set(zone.name, created);
  return created;
}

const lastParts = new Map<string, { second: number; parts: LocalParts }>();

const YEAR_1900_MS = Date.UTC(1900, 0, 1);
const YEAR_10000_MS = Date.UTC(10_000, 0, 1);

function universalPartsAt(atMs: number): LocalParts {
  const at = new Date(atMs);
  return {
    year: at.getUTCFullYear(), month: at.getUTCMonth() + 1, day: at.getUTCDate(),
    hour: at.getUTCHours(), minute: at.getUTCMinutes(), second: at.getUTCSeconds(), weekday: at.getUTCDay(),
  };
}

export function partsAt(zone: TimeZone, atMs: number): LocalParts {
  if (zone.rule !== null) return partsAt(TimeZone.UTC, atMs + zone.rule.offsetSecondsAt(atMs) * 1000);

  if (zone.name === 'UTC' && atMs >= YEAR_1900_MS && atMs < YEAR_10000_MS) return universalPartsAt(atMs);

  const second = Math.floor(atMs / 1000);
  const remembered = lastParts.get(zone.name);
  if (remembered && remembered.second === second) return remembered.parts;

  const fields: Record<string, string> = {};
  for (const part of formatterFor(zone).formatToParts(new Date(second * 1000))) {
    fields[part.type] = part.value;
  }
  const number = (type: string): number => Number.parseInt(fields[type] ?? '', 10) || 0;

  const parts: LocalParts = Object.freeze({
    year: number('year'),
    month: number('month'),
    day: number('day'),
    hour: number('hour') % 24,
    minute: number('minute'),
    second: number('second'),
    weekday: WEEKDAYS[fields.weekday ?? ''] ?? 0,
  });
  lastParts.set(zone.name, { second, parts });
  return parts;
}

export function partsAtOffset(offsetMinutes: number, atMs: number): LocalParts {
  return partsAt(TimeZone.UTC, atMs + offsetMinutes * 60_000);
}

export function offsetSecondsAt(zone: TimeZone, atMs: number): number {
  const local = partsAt(zone, atMs);
  const asUtc = civilUtcMs(
    local.year, local.month - 1, local.day,
    local.hour, local.minute, local.second,
  );
  return asUtc / 1000 - Math.floor(atMs / 1000);
}

export function offsetMinutesAt(zone: TimeZone, atMs: number): number {
  return Math.round(offsetSecondsAt(zone, atMs) / 60);
}

export function localMsAt(zone: TimeZone, atMs: number): number {
  return atMs + offsetSecondsAt(zone, atMs) * 1000;
}

export function utcMsForLocal(zone: TimeZone, localMs: number): number {
  const guess = localMs - offsetSecondsAt(zone, localMs) * 1000;
  return localMs - offsetSecondsAt(zone, guess) * 1000;
}

export function standardOffsetMinutes(zone: TimeZone, atMs: number): number {
  const year = partsAt(zone, atMs).year;
  return Math.min(
    offsetMinutesAt(zone, Date.UTC(year, 0, 1)),
    offsetMinutesAt(zone, Date.UTC(year, 6, 1)),
  );
}

export function isDaylightSavingAt(zone: TimeZone, atMs: number): boolean {
  if (zone.rule !== null) return zone.rule.isSummerAt(atMs);
  return offsetMinutesAt(zone, atMs) > standardOffsetMinutes(zone, atMs);
}

export function observesDaylightSaving(zone: TimeZone, atMs: number): boolean {
  const year = partsAt(zone, atMs).year;
  return offsetMinutesAt(zone, Date.UTC(year, 0, 1))
    !== offsetMinutesAt(zone, Date.UTC(year, 6, 1));
}

export function formatOffsetCompact(minutes: number): string {
  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  return `${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}`
    + String(abs % 60).padStart(2, '0');
}
