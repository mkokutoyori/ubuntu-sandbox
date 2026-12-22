import { strtolWhole } from '@/network/core/CRuntime';
import { parseGnuDate } from '@/network/core/time/GnuDateInput';
import { abbreviationInTzdata } from '@/network/devices/linux/time/TimezoneDatabase';
import type { TimeZone } from '@/network/core/time/TimeZone';

export const DAY_SECONDS = 24 * 3600;
export const NO_DATE = -1;
export const INVALID_DATE = -2;

export function strtoday(text: string, clock: { nowMs(): number; zone(): TimeZone | null }): number {
  if (text === '') return NO_DATE;
  if (/^-? *\d*$/.test(text)) return strtolWhole(text, 0) ?? INVALID_DATE;
  const at = parseGnuDate(text, { nowMs: clock.nowMs(), zone: clock.zone(), abbreviationAt: abbreviationInTzdata });
  return at === null ? INVALID_DATE : Math.trunc((Math.floor(at / 1000) + DAY_SECONDS / 2) / DAY_SECONDS);
}

export function isoDate(days: number): string {
  if (days < 0) return 'never';
  return new Date(days * DAY_SECONDS * 1000).toISOString().slice(0, 10);
}
