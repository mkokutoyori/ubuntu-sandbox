import type { RmanConfigSnapshot } from '../session/RmanConfig';

export type OptimizedTarget = 'datafiles' | 'archivedLogs' | 'backupFiles';

export function optimizedTarget(mode: string, ranged: boolean): OptimizedTarget | null {
  if (mode === 'database' || mode === 'incremental') return 'datafiles';
  if (mode === 'archivelog') return ranged ? null : 'archivedLogs';
  if (mode === 'backupsets' || mode === 'recoveryArea' || mode === 'datafilecopyAll' || mode === 'datafilecopyName') return 'backupFiles';
  return null;
}

export function identicalBackupsNeeded(target: OptimizedTarget, config: RmanConfigSnapshot, requestedCopies: number | undefined): number {
  if (target === 'backupFiles') return requestedCopies ?? 1;
  if (target === 'archivedLogs') return requestedCopies ?? config.archivelogBackupCopies;
  const retention = config.retentionPolicy;
  if (retention.kind === 'redundancy' && retention.value !== null) return retention.value + 1;
  if (retention.kind === 'recovery_window') return 1;
  return requestedCopies ?? config.datafileBackupCopies;
}
