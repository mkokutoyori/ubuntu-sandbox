/**
 * DBA_FREE_SPACE — free extents per data file, from real storage.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import { DEFAULT_BLOCK_SIZE, SMALL_FILE_HEADER_BYTES, TABLESPACE_FILE_HEADER_BYTES } from './_fileSize';

registerView({
  name: 'DBA_FREE_SPACE',
  comment: 'Free extents',
  query({ storage }) {
    const rows: (string | number)[][] = [];
    const files = storage.listDatafiles();
    for (const ts of storage.getAllTablespaces()) {
      if (ts.type === 'TEMPORARY') continue;
      const blockSize = ts.blockSize || DEFAULT_BLOCK_SIZE;
      let remainingUsed = storage.getTablespaceUsedBytes(ts.name);
      for (const file of files.filter(f => f.tablespace === ts.name)) {
        const header = file.sizeBytes > TABLESPACE_FILE_HEADER_BYTES ? TABLESPACE_FILE_HEADER_BYTES : SMALL_FILE_HEADER_BYTES;
        const unit = ts.allocationType === 'UNIFORM' ? ts.initialExtent : SMALL_FILE_HEADER_BYTES;
        const capacity = Math.floor(Math.max(file.sizeBytes - header, 0) / unit) * unit;
        const usedHere = Math.min(remainingUsed, capacity);
        remainingUsed -= usedHere;
        const freeBytes = capacity - usedHere;
        if (freeBytes <= 0) continue;
        rows.push([ts.name, file.fileNo, (header + usedHere) / blockSize, freeBytes, freeBytes / blockSize, file.fileNo]);
      }
    }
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
