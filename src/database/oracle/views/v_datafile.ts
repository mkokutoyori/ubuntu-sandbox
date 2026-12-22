/**
 * V$DATAFILE — permanent data files. Temporary files belong to
 * V$TEMPFILE. The dictionary cross-validation
 *   SELECT COUNT(*) FROM v$datafile = SELECT COUNT(*) FROM dba_data_files
 * relies on this exclusion.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber, oracleDate } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import { datafileLastChange, datafileStatus } from './_datafileStatus';
import { parseSize } from './_fileSize';
import { SEEDED_CREATION_SCN } from './_datafileHeader';
import { datafileCheckpoint } from './_datafileCheckpoint';

/** Stable, deterministic creation timestamp for the seeded datafiles. */
const DEFAULT_CREATION_TIME = new Date('2026-01-01T00:00:00Z');

registerView({
  name: 'V$DATAFILE',
  comment: 'Data file information',
  query({ storage, instance }) {
    const rows: (string | number | Date | null)[][] = [];
    let fileNum = 1;
    let tsNum = 0;
    for (const ts of storage.getAllTablespaces()) {
      // TS# identifies the tablespace: every datafile of one tablespace
      // shares it (real Oracle stores it in the control file).
      const currentTsNum = tsNum++;
      if (ts.type === 'TEMPORARY') continue;
      for (const df of ts.datafiles) {
        const bytes = parseSize(df.size);
        rows.push([
          fileNum,
          df.path,
          currentTsNum,
          ts.name,
          bytes,
          Math.floor(bytes / (ts.blockSize || 8192)),
          ts.blockSize || 8192,
          datafileStatus(ts, df),
          ts.status === 'READ ONLY' ? 'READ ONLY' : (ts.status === 'OFFLINE' ? 'DISABLED' : 'READ WRITE'),
          df.creation === undefined ? DEFAULT_CREATION_TIME : new Date(df.creation.timeMs),
          datafileCheckpoint(df, instance).scn,
          datafileCheckpoint(df, instance).time,
          df.autoextend ? 'YES' : 'NO',
          'NO',
          datafileLastChange(ts, df, instance),
          df.creation?.scn ?? SEEDED_CREATION_SCN,
        ]);
        fileNum++;
      }
    }
    return queryResult(
      [
        { name: 'FILE#', dataType: oracleNumber(10) },
        { name: 'NAME', dataType: oracleVarchar2(513) },
        { name: 'TS#', dataType: oracleNumber(10) },
        { name: 'TS#_NAME', dataType: oracleVarchar2(30) },
        { name: 'BYTES', dataType: oracleNumber(20) },
        { name: 'BLOCKS', dataType: oracleNumber(20) },
        { name: 'BLOCK_SIZE', dataType: oracleNumber(10) },
        { name: 'STATUS', dataType: oracleVarchar2(7) },
        { name: 'ENABLED', dataType: oracleVarchar2(10) },
        { name: 'CREATION_TIME', dataType: oracleDate() },
        { name: 'CHECKPOINT_CHANGE#', dataType: oracleNumber(20) },
        { name: 'CHECKPOINT_TIME', dataType: oracleDate() },
        { name: 'AUTOEXTENSIBLE', dataType: oracleVarchar2(3) },
        { name: 'RECOVER', dataType: oracleVarchar2(3) },
        { name: 'LAST_CHANGE#', dataType: oracleNumber(20) },
        { name: 'CREATION_CHANGE#', dataType: oracleNumber(20) },
      ],
      rows
    );
  },
});
