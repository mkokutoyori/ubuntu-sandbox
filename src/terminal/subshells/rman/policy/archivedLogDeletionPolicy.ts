import type { RmanConfigSnapshot } from '../session/RmanConfig';
import { timesBackedUp, type BackedUpArchivedLog, type RangedArchivedLog } from '../core/archivedLogRange';
import { RMAN_ERRORS, rmanMessage } from '../core/RmanMessages';

export interface ArchivedLogDeletionRule {
  readonly backups: number;
  readonly device: 'DISK' | 'SBT';
}

type BackupSetView = { type: string; deviceType?: string; archivedLogs?: ReadonlyArray<BackedUpArchivedLog> };

export function archivedLogDeletionRule(config: RmanConfigSnapshot | undefined): ArchivedLogDeletionRule | null {
  const backups = config?.archivelogDeletionBackups ?? null;
  if (config?.archivelogDeletionPolicy !== 'BACKED_UP' || backups === null) return null;
  return { backups: backups.times, device: backups.device === 'DISK' ? 'DISK' : 'SBT' };
}

export function deletionPolicyAllows(rule: ArchivedLogDeletionRule | null, sets: ReadonlyArray<BackupSetView>, log: RangedArchivedLog): boolean {
  return rule === null || timesBackedUp(sets, log, rule.device) >= rule.backups;
}

export function archivedLogKeptLines(log: { readonly path: string; readonly thread: number; readonly sequence: number }): string[] {
  return [RMAN_ERRORS.RMAN_08138, rmanMessage(RMAN_ERRORS.RMAN_08515, log.path, log.thread, log.sequence)];
}

export function serializeDeletionRule(rule: ArchivedLogDeletionRule | null): string | undefined {
  return rule === null ? undefined : `${rule.backups}:${rule.device}`;
}

export function parseDeletionRule(text: string | undefined): ArchivedLogDeletionRule | null {
  const match = /^(\d+):(DISK|SBT)$/.exec(text ?? '');
  return match === null ? null : { backups: Number(match[1]), device: match[2] as 'DISK' | 'SBT' };
}
