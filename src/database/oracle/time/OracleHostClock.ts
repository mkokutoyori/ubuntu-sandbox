import { simulationNowMs } from '@/network/core/SystemClock';
import { TimeZone } from '@/network/core/time/TimeZone';
import { offsetMinutesAt } from '@/network/core/time/TimeZoneRegistry';
import { formatOracleOffset, oracleTimestampText, type OracleTimeZoneSpec } from './OracleTimeZone';
import { renderDateFormat } from '../functions/dateFormatModel';

export interface OracleHostClock {
  nowMs(): number;
  zoneName(): string;
}

export const DEFAULT_HOST_CLOCK: OracleHostClock = {
  nowMs: () => simulationNowMs(),
  zoneName: () => 'UTC',
};

let scopedClock: OracleHostClock | null = null;

export function withHostClock<T>(clock: OracleHostClock, run: () => T): T {
  const outer = scopedClock;
  scopedClock = clock;
  try {
    return run();
  } finally {
    scopedClock = outer;
  }
}

export function hostNowMs(): number {
  return scopedClock === null ? simulationNowMs() : scopedClock.nowMs();
}

export function hostNowDate(): Date {
  return new Date(hostNowMs());
}

export function hostZoneOf(clock: OracleHostClock): TimeZone {
  return TimeZone.parse(clock.zoneName()) ?? TimeZone.UTC;
}

export function hostOffsetSpec(clock: OracleHostClock): OracleTimeZoneSpec {
  return { kind: 'offset', minutes: offsetMinutesAt(hostZoneOf(clock), clock.nowMs()) };
}

export function hostOffsetLabel(clock: OracleHostClock): string {
  return formatOracleOffset(offsetMinutesAt(hostZoneOf(clock), clock.nowMs()));
}

export interface OracleClockReading {
  sysdate: string;
  currentDate: string;
  systimestamp: string;
  currentTimestamp: string;
  localTimestamp: string;
  dbTimeZone: string;
  sessionTimeZone: string;
}

export function hostWallDate(clock: OracleHostClock, atMs: number = clock.nowMs()): Date {
  return new Date(atMs + offsetMinutesAt(hostZoneOf(clock), atMs) * 60_000);
}

export function hostBannerDate(clock: OracleHostClock): string {
  return renderDateFormat(hostWallDate(clock), 'Dy Mon DD YYYY');
}

export function hostAuditStamp(clock: OracleHostClock): string {
  return `${renderDateFormat(hostWallDate(clock), 'Dy Mon DD HH24:MI:SS YYYY')} ${hostOffsetLabel(clock)}`;
}

export const BANNER_TIME_FORMAT = 'Dy Mon DD HH24:MI:SS YYYY';

export function hostBannerTime(clock: OracleHostClock, language?: string): string {
  return renderDateFormat(hostWallDate(clock), BANNER_TIME_FORMAT, 'timestamp', { language }).replace(/ {2,}/g, ' ');
}

export function hostTimestampTzText(clock: OracleHostClock, atMs: number): string {
  return oracleTimestampText(atMs, offsetMinutesAt(hostZoneOf(clock), atMs));
}

export function hostWallTime(clock: OracleHostClock): string {
  return hostWallDate(clock).toISOString().slice(11, 19);
}

export function hostWallIso(clock: OracleHostClock): string {
  return hostWallDate(clock).toISOString().slice(0, -1);
}
