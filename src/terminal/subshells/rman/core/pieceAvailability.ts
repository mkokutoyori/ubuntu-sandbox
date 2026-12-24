import { channelsInForce } from './channelAllocation';
import { archivedLogStamp, oracleStamp } from './pureUtils';
import { recidOf } from '../catalog/recovery/CatalogedRepository';
import type { BackupPiece } from '../catalog/types';
import type { ArchivedLogRecord } from '../integration/IRmanOracleContext';
import type { RmanCommandContext } from '../commands/types';
import type { AvailabilityObject, AvailabilityStatus, RepositoryObjectKind } from './availabilityChange';

export function channelWidth(status: AvailabilityStatus, { pool, userChannels, config }: RmanCommandContext): number {
  const inForce = channelsInForce(userChannels, config?.snapshot()).length;
  const heldByUser = (userChannels?.size ?? 0) > 0;
  return status === 'AVAILABLE' || heldByUser ? inForce : Math.max(1, pool?.automaticCount() ?? 1);
}

export function pieceAvailability(kind: Exclude<RepositoryObjectKind, 'archived log'>, piece: BackupPiece, { catalog, ctx }: RmanCommandContext): AvailabilityObject {
  return {
    kind, path: piece.path, identity: `RECID=${recidOf(piece)} STAMP=${oracleStamp(ctx, piece.completionTime)}`,
    present: ctx.vfs.fileExists(piece.path),
    change: verdict => {
      if (verdict === 'EXPIRED') catalog.expirePiece(piece.key);
      else catalog.setSetStatus(piece.bsKey, verdict, [piece.key.bpKey]);
      ctx.recordBackupPieceExpired?.(piece.path, verdict === 'EXPIRED');
    },
  };
}

export function archivedLogAvailability(log: ArchivedLogRecord, { ctx }: RmanCommandContext): AvailabilityObject {
  return {
    kind: 'archived log', path: log.path, identity: `RECID=${log.recid ?? 0} STAMP=${archivedLogStamp(ctx, log)}`,
    present: ctx.vfs.fileExists(log.path),
    change: verdict => (verdict === 'EXPIRED' ? ctx.recordArchivedLogExpired?.(log.path, true) : ctx.recordArchivedLogUnavailable?.(log.path, verdict === 'UNAVAILABLE')),
  };
}
