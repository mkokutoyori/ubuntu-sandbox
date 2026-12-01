import type { BackupSet } from './types';

export function isKept(set: BackupSet, nowMs: number): boolean {
  if (set.keepForever === true) return true;
  return set.keepUntilMs !== undefined && set.keepUntilMs > nowMs;
}
