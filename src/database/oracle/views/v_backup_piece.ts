import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'V$BACKUP_PIECE',
  comment: 'RMAN backup pieces',
  query({ instance, runtime }) {
    return queryResult(
      [
        col.num('RECID'),
        col.num('STAMP'),
        col.num('SET_STAMP'),
        col.num('SET_COUNT'),
        col.num('PIECE#'),
        col.num('COPY#'),
        col.str('DEVICE_TYPE', 17),
        col.str('HANDLE', 513),
        col.str('COMMENTS', 64),
        col.str('MEDIA', 65),
        col.num('MEDIA_POOL'),
        col.str('CONCUR', 3),
        col.str('TAG', 32),
        col.str('STATUS', 1),
        col.date('START_TIME'),
        col.date('COMPLETION_TIME'),
        col.num('ELAPSED_SECONDS'),
        col.str('DELETED', 3),
        col.num('BYTES'),
        col.str('IS_RECOVERY_DEST_FILE', 3),
        col.num('RMAN_STATUS_RECID'),
        col.num('RMAN_STATUS_STAMP'),
        col.str('COMPRESSED', 3),
        col.str('BACKED_BY_VSS', 3),
        col.str('ENCRYPTED', 3),
        col.str('BACKED_BY_OSB', 3),
        col.str('FOR_XTTS', 3),
        col.str('SAME_ENDIAN', 3),
        col.str('GUID', 32),
        col.num('CON_ID'),
      ],
      runtime.backups.map(b => [
        b.pieceId, instance.stampAt(b.completedAt), instance.stampAt(b.startedAt), b.setCount,
        b.pieceNo, b.copyNo ?? 1, 'DISK', b.handle, 'NONE', null, 0, 'NO', b.tag,
        b.status === 'COMPLETED' ? 'A' : b.status === 'DELETED' ? 'D' : 'X',
        new Date(b.startedAt).toISOString(),
        new Date(b.completedAt).toISOString(),
        Math.max(1, Math.round((b.completedAt - b.startedAt) / 1000)),
        b.status === 'DELETED' ? 'YES' : 'NO',
        b.bytes,
        b.handle.includes('/fast_recovery_area/') ? 'YES' : 'NO',
        b.rmanStatus?.recid ?? 0, b.rmanStatus?.stamp ?? 0, 'NO', 'NO', 'NO', 'NO', 'NO', 'YES', null, 0,
      ]),
    );
  },
});
