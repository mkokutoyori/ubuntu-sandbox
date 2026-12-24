import { queryResult } from '../../engine/executor/ResultSet';
import { oracleTimestamp } from '../../engine/catalog/DataType';
import { col } from './_columns';
import { registerView } from './registry';

registerView({
  name: 'V$RESTORE_POINT',
  comment: 'Restore points',
  query({ instance }) {
    return queryResult(
      [
        col.num('SCN'), col.num('DATABASE_INCARNATION#'), col.str('GUARANTEE_FLASHBACK_DATABASE', 3), col.num('STORAGE_SIZE'), { name: 'TIME', dataType: oracleTimestamp(9) }, { name: 'RESTORE_POINT_TIME', dataType: oracleTimestamp(9) },
        col.str('PRESERVED', 3), col.str('NAME', 128), col.str('PDB_RESTORE_POINT', 3), col.str('CLEAN_PDB_RESTORE_POINT', 3), col.num('PDB_INCARNATION#'), col.str('REPLICATED', 3), col.num('CON_ID'),
      ],
      instance.getRestorePoints().map(p => [p.scn, p.incarnation, p.guarantee ? 'YES' : 'NO', instance.restorePointStorageBytes(p), instance.wallTimestampAt(p.time.getTime()), p.restorePointTime === undefined ? null : instance.wallTimestampAt(p.restorePointTime.getTime()), p.preserved ? 'YES' : 'NO', p.name, 'NO', 'NO', 0, 'NO', 0]),
    );
  },
});
