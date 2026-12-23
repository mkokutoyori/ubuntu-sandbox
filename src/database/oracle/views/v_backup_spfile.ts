import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

const SPFILE_BYTES = 32768;

registerView({
  name: 'V$BACKUP_SPFILE',
  comment: 'Server parameter files in backup sets',
  query({ instance, runtime }) {
    return queryResult(
      [
        col.num('RECID'),
        col.num('STAMP'),
        col.num('SET_STAMP'),
        col.num('SET_COUNT'),
        col.date('MODIFICATION_TIME'),
        col.num('BYTES'),
        col.date('COMPLETION_TIME'),
        col.str('DB_UNIQUE_NAME', 30),
        col.num('CON_ID'),
        col.str('GUID', 32),
      ],
      runtime.backups.filter(b => b.spfileModifiedAt !== undefined && b.pieceNo === 1 && (b.copyNo ?? 1) === 1).map((b, index) => [
        index + 1, instance.stampAt(b.completedAt), instance.stampAt(b.startedAt), b.setCount,
        new Date(b.spfileModifiedAt as number).toISOString(), SPFILE_BYTES, new Date(b.completedAt).toISOString(),
        instance.getParameter('db_unique_name') ?? instance.config.sid, 0, null,
      ]),
    );
  },
});
