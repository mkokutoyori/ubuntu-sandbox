/**
 * DBA_EXTENTS — the extents of every segment of DBA_SEGMENTS.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import { describeSegments } from '../storage/SegmentCatalog';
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
        { name: 'BYTES', dataType: oracleNumber(20) },
        { name: 'BLOCKS', dataType: oracleNumber(20) },
      ],
      describeSegments(storage).flatMap(s => s.extentBlocks.map((blocks, extentId) => [
        s.owner, s.name, s.partition ?? null, s.type, s.tablespace, extentId, blocks * DEFAULT_BLOCK_SIZE, blocks,
      ]))
    );
  },
});
