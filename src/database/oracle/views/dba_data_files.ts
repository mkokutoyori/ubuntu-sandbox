/**
 * DBA_DATA_FILES — permanent data files. Temporary tablespaces live
 * in DBA_TEMP_FILES, never here (cross-validation with V$DATAFILE
 * depends on this exclusion).
 */

import { autoextendIncrementBytes } from '../OracleStorage';
import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import { datafileStatus } from './_datafileStatus';
import { parseSize, bytesToBlocks, DEFAULT_BLOCK_SIZE, fileCeilingBytes, fileHeaderBytes } from './_fileSize';

registerView({
  name: 'DBA_DATA_FILES',
  comment: 'Data files',
  query({ storage }) {
    const rows: (string | number | null)[][] = [];
    for (const { fileNo, relativeFileNo, tablespace: ts, entry: df } of storage.numberedDatafiles()) {
      if (ts.status === 'OFFLINE' || df.offline === true) {
        rows.push([df.path, fileNo, ts.name, null, null, 'AVAILABLE', relativeFileNo, null, null, null, null, null, null, datafileStatus(ts, df), 'OFF']);
        continue;
      }
      const bytes = parseSize(df.size);
      const blocks = bytesToBlocks(bytes, ts.blockSize || DEFAULT_BLOCK_SIZE);
      const maxBytes = df.autoextend
        ? fileCeilingBytes(df.maxSize, ts.bigfile)
        : 0;
      const maxBlocks = bytesToBlocks(maxBytes, ts.blockSize || DEFAULT_BLOCK_SIZE);
      const userBytes = Math.max(bytes - fileHeaderBytes(bytes), 0);
      const userBlocks = bytesToBlocks(userBytes, ts.blockSize || DEFAULT_BLOCK_SIZE);
      rows.push([
        df.path,
        fileNo,
        ts.name,
        bytes,
        blocks,
        'AVAILABLE',
        relativeFileNo,
        df.autoextend ? 'YES' : 'NO',
        maxBytes,
        maxBlocks,
        df.autoextend ? bytesToBlocks(autoextendIncrementBytes(df), ts.blockSize || DEFAULT_BLOCK_SIZE) : 0,
        userBytes,
        userBlocks,
        datafileStatus(ts, df),
        'OFF',
      ]);
    }
    return queryResult(
      [
        { name: 'FILE_NAME', dataType: oracleVarchar2(513) },
        { name: 'FILE_ID', dataType: oracleNumber(10) },
        { name: 'TABLESPACE_NAME', dataType: oracleVarchar2(30) },
        { name: 'BYTES', dataType: oracleNumber(20) },
        { name: 'BLOCKS', dataType: oracleNumber(20) },
        { name: 'STATUS', dataType: oracleVarchar2(9) },
        { name: 'RELATIVE_FNO', dataType: oracleNumber(10) },
        { name: 'AUTOEXTENSIBLE', dataType: oracleVarchar2(3) },
        { name: 'MAXBYTES', dataType: oracleNumber(20) },
        { name: 'MAXBLOCKS', dataType: oracleNumber(20) },
        { name: 'INCREMENT_BY', dataType: oracleNumber(20) },
        { name: 'USER_BYTES', dataType: oracleNumber(20) },
        { name: 'USER_BLOCKS', dataType: oracleNumber(20) },
        { name: 'ONLINE_STATUS', dataType: oracleVarchar2(7) },
        { name: 'LOST_WRITE_PROTECT', dataType: oracleVarchar2(7) },
      ],
      rows
    );
  },
});
