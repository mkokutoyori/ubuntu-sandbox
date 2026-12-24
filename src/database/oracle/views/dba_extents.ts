/**
 * DBA_EXTENTS — the extents of every segment of DBA_SEGMENTS.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import { segmentExtents } from '../storage/SegmentCatalog';
import { DEFAULT_BLOCK_SIZE } from './_fileSize';

registerView({
  name: 'DBA_EXTENTS',
  comment: 'Data extents',
  query({ storage }) {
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
      segmentExtents(storage).map(({ segment: s, extentId, fileId, blockId, blocks }) =>
        [s.owner, s.name, s.partition ?? null, s.type, s.tablespace, extentId, fileId, blockId, blocks * DEFAULT_BLOCK_SIZE, blocks, fileId])
    );
  },
});
