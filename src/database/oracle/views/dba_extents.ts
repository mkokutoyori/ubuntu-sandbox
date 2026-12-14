/**
 * DBA_EXTENTS — the extents of every segment of DBA_SEGMENTS.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import { describeSegments } from '../storage/SegmentCatalog';
import { DEFAULT_BLOCK_SIZE, TABLESPACE_FILE_HEADER_BYTES } from './_fileSize';

registerView({
  name: 'DBA_EXTENTS',
  comment: 'Data extents',
  query({ storage }) {
    const firstFile = new Map<string, number>();
    for (const file of storage.listDatafiles()) if (!firstFile.has(file.tablespace)) firstFile.set(file.tablespace, file.fileNo);
    const nextBlock = new Map<string, number>();
    return queryResult(
      [
        { name: 'OWNER', dataType: oracleVarchar2(30) },
        { name: 'SEGMENT_NAME', dataType: oracleVarchar2(30) },
        { name: 'PARTITION_NAME', dataType: oracleVarchar2(30) },
        { name: 'SEGMENT_TYPE', dataType: oracleVarchar2(18) },
        { name: 'TABLESPACE_NAME', dataType: oracleVarchar2(30) },
        { name: 'EXTENT_ID', dataType: oracleNumber(10) },
        { name: 'FILE_ID', dataType: oracleNumber(10) },
        { name: 'BLOCK_ID', dataType: oracleNumber(20) },
        { name: 'BYTES', dataType: oracleNumber(20) },
        { name: 'BLOCKS', dataType: oracleNumber(20) },
        { name: 'RELATIVE_FNO', dataType: oracleNumber(10) },
      ],
      describeSegments(storage).flatMap(s => s.extentBlocks.map((blocks, extentId) => {
        const file = firstFile.get(s.tablespace) ?? null;
        const start = nextBlock.get(s.tablespace) ?? TABLESPACE_FILE_HEADER_BYTES / DEFAULT_BLOCK_SIZE;
        nextBlock.set(s.tablespace, start + blocks);
        return [s.owner, s.name, s.partition ?? null, s.type, s.tablespace, extentId, file, start, blocks * DEFAULT_BLOCK_SIZE, blocks, file];
      }))
    );
  },
});
