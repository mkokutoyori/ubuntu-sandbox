import type { RedoLogGroup, StandbyLogGroup } from '../OracleInstance';
import type { SavedFailures } from '../diagnostics/FailureRegistry';
import type {
  RuntimeArchivedLogRecord, RuntimeBackupCorruptionRecord, RuntimeBackupRecord, RuntimeLogHistoryRecord, RuntimeRmanStatusRecord,
} from '../views/OracleRuntimeState';

export interface SavedRedo {
  readonly sequence: number;
  readonly currentGroup: number;
  readonly groups: readonly RedoLogGroup[];
  readonly standbyGroups: readonly StandbyLogGroup[];
  readonly archivedThroughScn: number;
  readonly stream: string;
}

export interface SavedInstanceRecords {
  readonly redo: SavedRedo;
  readonly archivedLogs: readonly RuntimeArchivedLogRecord[];
  readonly logHistory: readonly RuntimeLogHistoryRecord[];
  readonly backups: readonly RuntimeBackupRecord[];
  readonly backupCorruptions: readonly RuntimeBackupCorruptionRecord[];
  readonly rmanStatus: readonly RuntimeRmanStatusRecord[];
  readonly failures?: SavedFailures;
}
