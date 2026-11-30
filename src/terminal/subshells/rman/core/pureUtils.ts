/**
 * Pure utility functions used across the RMAN module.
 * Every function is referentially transparent (except generatePieceName
 * which uses Math.random; its output prefix is still deterministic).
 */

import { simulationNowMs } from '@/network/core/SystemClock';
import { ZonedDate } from '@/network/core/time/ZonedDate';

import type { RmanTag } from '../values/RmanTag';
import { omfBackupPiecePath } from '@/database/oracle/storage/OracleManagedFiles';
import type { OmfBackupKind } from '@/database/oracle/storage/OracleManagedFiles';

/** Format a duration in ms as HH:MM:SS. */
export function formatElapsed(ms: number): string {
  const s = Math.floor(ms / 1000);
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}`;
}

/**
 * Simulated backup throughput, used to derive a plausible "elapsed
 * time" from a backup set's declared size — real RMAN's duration
 * scales with the amount of data moved, so a LEVEL 1 incremental
 * (a fraction of a LEVEL 0/FULL's size) must not report the same
 * elapsed time as the backup it's incremental against.
 */
const SIMULATED_BACKUP_THROUGHPUT_BYTES_PER_SEC = 50 * 1_048_576; // 50 MB/s

/** Derive an elapsed-time estimate (ms) from a backup set's size. */
export function simulateBackupElapsedMs(sizeBytes: number): number {
  return Math.max(1000, Math.round((sizeBytes / SIMULATED_BACKUP_THROUGHPUT_BYTES_PER_SEC) * 1000));
}

/** Format a byte count as "B" / "K" / "M" / "G". */
export function formatSize(bytes: number): string {
  if (bytes >= 1_073_741_824) return `${(bytes / 1_073_741_824).toFixed(2)}G`;
  if (bytes >= 1_048_576)     return `${(bytes / 1_048_576).toFixed(2)}M`;
  if (bytes >= 1_024)         return `${(bytes / 1_024).toFixed(2)}K`;
  return `${bytes}B`;
}

const ORACLE_STAMP_EPOCH_SECONDS = 567_993_600;

export function oracleStamp(epochMs: number): number {
  return Math.floor(epochMs / 1000) - ORACLE_STAMP_EPOCH_SECONDS;
}

export function rmanNowMs(ctx: { hostNowMs?(): number } | undefined): number {
  return ctx?.hostNowMs?.() ?? simulationNowMs();
}

export const RMAN_FALLBACK_SCN = 1_892_354;

export function rmanCurrentScn(ctx: { getCurrentScn?(): number } | undefined): number {
  const scn = ctx?.getCurrentScn?.() ?? 0;
  return scn > 0 ? scn : RMAN_FALLBACK_SCN;
}

export function rmanWall(
  ctx: { hostZoneName?(): string; hostNowMs?(): number } | undefined,
  atMs: number = rmanNowMs(ctx),
): Date {
  return ZonedDate.in(atMs, ctx?.hostZoneName?.() ?? 'UTC');
}

export function rmanWallDay(wall: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${wall.getFullYear()}-${pad(wall.getMonth() + 1)}-${pad(wall.getDate())}`;
}

export function generatePieceName(
  dbName: string,
  tag: RmanTag,
  recoveryFileDest: string,
  kind: OmfBackupKind = 'datafile-full',
  at: Date = rmanWall(undefined),
): string {
  return omfBackupPiecePath(recoveryFileDest, dbName, kind, tag.label, at);
}

/** MM/DD/YYYY HH:MM:SS — the time of an RMAN-03002 or RMAN-03009 failure line. */
export function formatFailureTime(d: Date = rmanWall(undefined)): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}/${pad(d.getDate())}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** DD-MON-YY — the date RMAN prints on its Starting, Finished and listing lines. */
export function formatOracleDate(d: Date = rmanWall(undefined)): string {
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}-${months[d.getMonth()]}-${pad(d.getFullYear() % 100)}`;
}

/** Day Mon DD HH:MM:SS YYYY — the time of the RMAN banner. */
export function formatBannerTime(d: Date = rmanWall(undefined)): string {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${days[d.getDay()]} ${months[d.getMonth()]} ${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} ${d.getFullYear()}`;
}
