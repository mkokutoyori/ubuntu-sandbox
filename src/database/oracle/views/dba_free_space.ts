/**
 * DBA_FREE_SPACE — free extents per data file, from real storage.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import { datafileSpace } from '../storage/DatafileSpace';

registerView({
  name: 'DBA_FREE_SPACE',
  comment: 'Free extents',
  query({ storage }) {
    const unreadable = new Set(storage.numberedDatafiles().filter(({ tablespace, entry }) => tablespace.status === 'OFFLINE' || entry.offline === true).map(({ fileNo }) => fileNo));
    const rows = datafileSpace(storage)
      .filter(file => file.freeBytes > 0 && !unreadable.has(file.fileNo))
      .map(file => [file.tablespace, file.fileNo, (file.headerBytes + file.usedBytes) / file.blockSize, file.freeBytes, file.freeBytes / file.blockSize, file.fileNo]);
    return queryResult(
      [
        { name: 'TABLESPACE_NAME', dataType: oracleVarchar2(30) },
        { name: 'FILE_ID', dataType: oracleNumber(10) },
        { name: 'BLOCK_ID', dataType: oracleNumber(20) },
        { name: 'BYTES', dataType: oracleNumber(20) },
        { name: 'BLOCKS', dataType: oracleNumber(20) },
        { name: 'RELATIVE_FNO', dataType: oracleNumber(20) },
      ],
      rows
    );
  },
});
