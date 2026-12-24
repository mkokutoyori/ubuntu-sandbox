import type { BackupSet } from './types';

export const KEPT_FOREVER = 'backup will never be obsolete';

export type KeepLimit = number | 'forever' | undefined;

export function isKept(set: BackupSet, nowMs: number): boolean {
  if (set.keepForever === true) return true;
  return set.keepUntilMs !== undefined && set.keepUntilMs > nowMs;
}

export function hasKeepAttributes(set: BackupSet): boolean {
  return set.keepForever === true || set.keepUntilMs !== undefined;
}

export function keepAttributes(limit: KeepLimit): Pick<BackupSet, 'keepUntilMs' | 'keepForever'> {
  return { keepUntilMs: typeof limit === 'number' ? limit : undefined, keepForever: limit === 'forever' };
}

export function keepOptions(set: BackupSet): 'NOLOGS' | 'BACKUP_LOGS' | null {
  if (!hasKeepAttributes(set)) return null;
  return set.keepLogs === false ? 'NOLOGS' : 'BACKUP_LOGS';
}
