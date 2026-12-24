/**
 * RmanEvent — central discriminated union of every event published on
 * the per-session RmanEventBus.
 *
 * Producers: RmanJobEngine, ReactiveChannelPool, InMemoryRmanCatalog,
 *            RmanSession (state transitions).
 * Consumers: ReactiveRmanSubShell, optional UI hooks, optional logger.
 */

import type { RmanError } from './RmanError';
import type { BackupKey } from '../values/BackupKey';
import type { RmanTag }   from '../values/RmanTag';
import type { Scn }       from '../values/Scn';

export type RmanOperation =
  | 'BACKUP_DATABASE'
  | 'BACKUP_ARCHIVELOG'
  | 'BACKUP_TABLESPACE'
  | 'AUTOBACKUP_CONTROLFILE'
  | 'RESTORE_DATABASE'
  | 'RESTORE_ARCHIVELOG'
  | 'RECOVER_DATABASE'
  | 'FLASHBACK_DATABASE'
  | 'DUPLICATE_DATABASE'
  | 'VALIDATE'
  | 'BLOCK_RECOVER'
  | 'RECOVER_COPY'
  | 'CROSSCHECK'
  | 'DELETE_EXPIRED'
  | 'DELETE_OBSOLETE'
  | 'LIST_BACKUP'
  | 'REPORT_SCHEMA'
  | 'SHOW_ALL'
  | 'CONNECT'
  | 'CONFIGURE';

export type RmanSessionState = 'IDLE' | 'CONNECTING' | 'CONNECTED' | 'RUNNING_JOB' | 'DISCONNECTED';

export interface ValidatedFile {
  readonly fileNo:         number;
  readonly path:           string;
  readonly status:         'OK' | 'FAILED';
  readonly markedCorrupt:  number;
  readonly emptyBlocks:    number;
  readonly blocksExamined: number;
  readonly highScn:        number;
  readonly thread?:        number;
  readonly dataBlocks?:    number;
  readonly indexBlocks?:   number;
  readonly failingBlocks?: number;
}

export interface BackupPieceInfo {
  readonly key:           BackupKey;
  readonly tag:           RmanTag;
  readonly path:          string;
  readonly sizeBytes:     number;
  readonly checkpointScn: Scn;
}

export type RmanEvent =
  // Session
  | { type: 'SESSION_STATE_CHANGED'; from: RmanSessionState; to: RmanSessionState }
  | { type: 'CONNECTED';             dbId: string; dbName: string; connectedAt: number }
  | { type: 'DISCONNECTED' }
  | { type: 'HOST_SHELL_REQUESTED' }
  // Job lifecycle
  | { type: 'JOB_STARTED';    jobId: string; operation: RmanOperation; startedAt: number; withoutBanner?: boolean; continuesSet?: boolean }
  | { type: 'JOB_COMPLETED';  jobId: string; operation: RmanOperation; elapsedMs: number; withoutBanner?: boolean }
  | { type: 'JOB_FAILED';     jobId: string; operation: RmanOperation; error: RmanError; elapsedMs: number; scriptName?: string; failedCommand?: string; channelId?: string; failedAtMs?: number }
  | { type: 'JOB_CANCELLED';  jobId: string; operation: RmanOperation }
  // Progress
  | { type: 'PROGRESS_UPDATED'; jobId: string; stepName: string; pct: number; message: string }
  // Channels
  | { type: 'CHANNEL_ALLOCATED'; channelId: string; sid: number; deviceType: 'DISK' | 'SBT' }
  | { type: 'CHANNEL_RELEASED';  channelId: string; implicit?: boolean }
  | { type: 'CHANNEL_ERROR';     channelId: string; error: RmanError }
  // Backup
  | { type: 'BACKUP_PIECE_STARTED'; jobId: string; channelId: string; what: string; pieceNo: number }
  | { type: 'BACKUP_PIECE_CREATED'; jobId: string; channelId: string; piece: BackupPieceInfo; copy?: { recid: number; stamp: number }; pieceNo?: number; duplicates?: ReadonlyArray<string> }
  | { type: 'BACKUP_SET_COMPLETE';  jobId: string; channelId: string; bsKey: number; tag: RmanTag; sizeBytes: number; elapsedMs: number; throttleMs?: number }
  | { type: 'BACKUP_VALIDATED';     jobId: string; what: string }
  | { type: 'BLOCK_RESTORED';       jobId: string; fileNo: number; blocks: number; from: string; tag?: string; fromCopy?: boolean }
  | { type: 'CROSSCHECK_PIECE';     jobId: string; kind: 'backup piece' | 'archived log' | 'datafile copy' | 'control file copy'; status: 'AVAILABLE' | 'EXPIRED'; path?: string; recid?: number; stamp?: number; thread?: number; sequence?: number }
  | { type: 'VALIDATION_REPORT';    jobId: string; channelId?: string; files: ReadonlyArray<ValidatedFile>; elapsedMs: number; throttleMs?: number; completion?: 'validation' | 'backup set' | 'none'; listing?: 'datafiles' | 'copies' | 'archived logs'; bytesRead?: number }
  | { type: 'ARCHIVELOG_DELETED';   jobId: string; path: string }
  | { type: 'BACKUP_PIECE_DELETED'; jobId: string; path: string; bpKey: number; stamp: number; uncataloged?: boolean; copyKind?: 'datafile copy' | 'control file copy' }
  | { type: 'DELETE_LISTING';       pieces: ReadonlyArray<{ bpKey: number; bsKey: number; pieceNo: number; copyNo?: number; status: string; path: string }> }
  | { type: 'DELETE_DONE';          deleted: number; moreToCome?: boolean; emptyMessage?: string; kind?: 'EXPIRED' | 'UNCATALOG' }
  // Restore / Recover
  | { type: 'RESTORE_DATAFILE_STARTED';   jobId: string; channelId: string; fileNo: number; to: string }
  | { type: 'RESTORE_DATAFILE_COMPLETED'; jobId: string; fileNo: number; elapsedMs: number; inSet?: boolean }
  | { type: 'RECOVER_STARTED';            jobId: string; fromScn: Scn }
  | { type: 'ARCHIVELOG_APPLIED';         jobId: string; thread: number; sequence: number; path: string; firstScn: number; nextScn: number }
  | { type: 'RECOVER_COMPLETED';          jobId: string; toScn: Scn; elapsedMs: number }
  // Catalog
  | { type: 'CATALOG_UPDATED'; operation: 'INSERT' | 'DELETE' | 'EXPIRE'; key: BackupKey }
  | { type: 'CROSSCHECK_DONE'; available: number; expired: number }
  // Configuration
  | { type: 'CONFIG_CHANGED'; key: string; oldValue: string; newValue: string }
  // Script parser (future use)
  | { type: 'SCRIPT_LINE_PARSED'; lineNo: number; command: string }
  | { type: 'SCRIPT_BLOCK_START'; blockId: string }
  | { type: 'SCRIPT_BLOCK_END';   blockId: string };
