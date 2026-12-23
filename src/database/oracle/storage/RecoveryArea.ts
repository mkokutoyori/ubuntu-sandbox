import type { OracleRuntimeState, RuntimeArchivedLogRecord } from '../views/OracleRuntimeState';
import { parseSize } from '../views/_fileSize';
import { REDO_BLOCK_SIZE } from './OracleFileSize';

export interface RecoveryAreaUsage {
  readonly destination:       string;
  readonly limitBytes:        number;
  readonly usedBytes:         number;
  readonly backupPieceBytes:  number;
  readonly backupPieceCount:  number;
  readonly archivedLogBytes:  number;
  readonly archivedLogCount:  number;
  readonly flashbackLogCount: number;
  readonly fileCount:         number;
}

const BLOCKS_OF_UNMEASURED_LOG = 2048;

export function archivedLogBlocks(log: RuntimeArchivedLogRecord): number {
  return log.blocks ?? BLOCKS_OF_UNMEASURED_LOG;
}

export function isInsideRecoveryArea(path: string, destination: string): boolean {
  if (!destination) return false;
  const root = destination.replace(/\/+$/, '');
  return path === root || path.startsWith(`${root}/`);
}

export function recoveryAreaUsage(
  destination: string,
  limitText: string | undefined,
  runtime: Pick<OracleRuntimeState, 'backups' | 'archivedLogs' | 'flashbackHistory'>,
): RecoveryAreaUsage {
  const pieces = runtime.backups.filter(b => b.status !== 'DELETED' && isInsideRecoveryArea(b.handle, destination));
  const logs = runtime.archivedLogs.filter(l => !l.deleted && isInsideRecoveryArea(l.name, destination));
  const backupPieceBytes = pieces.reduce((total, b) => total + b.bytes, 0);
  const archivedLogBytes = logs.reduce((total, log) => total + (archivedLogBlocks(log) + 1) * REDO_BLOCK_SIZE, 0);
  return {
    destination,
    limitBytes:        parseSize(limitText ?? '4G'),
    usedBytes:         backupPieceBytes + archivedLogBytes,
    backupPieceBytes,
    backupPieceCount:  pieces.length,
    archivedLogBytes,
    archivedLogCount:  logs.length,
    flashbackLogCount: runtime.flashbackHistory.length,
    fileCount:         pieces.length + logs.length,
  };
}
