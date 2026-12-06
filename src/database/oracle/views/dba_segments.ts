/**
 * DBA_SEGMENTS — one segment per table that holds or held a row and per index of such a table, sized by the autoallocate extent rules.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import { describeSegments } from '../storage/SegmentCatalog';
import { allocateExtents } from '../storage/BlockModel';
import { DEFAULT_BLOCK_SIZE } from './_fileSize';

registerView({
  name: 'DBA_SEGMENTS',
  comment: 'Storage segments',
  query({ storage, catalog }) {
    return queryResult(
      [
        { name: 'OWNER', dataType: oracleVarchar2(30) },
        { name: 'SEGMENT_NAME', dataType: oracleVarchar2(30) },
        { name: 'PARTITION_NAME', dataType: oracleVarchar2(30) },
        { name: 'SEGMENT_TYPE', dataType: oracleVarchar2(18) },
        { name: 'TABLESPACE_NAME', dataType: oracleVarchar2(30) },
        { name: 'BYTES', dataType: oracleNumber(20) },
        { name: 'BLOCKS', dataType: oracleNumber(20) },
        { name: 'EXTENTS', dataType: oracleNumber(10) },
        { name: 'INITIAL_EXTENT', dataType: oracleNumber(20) },
        { name: 'NEXT_EXTENT', dataType: oracleNumber(20) },
        { name: 'MIN_EXTENTS', dataType: oracleNumber(10) },
        { name: 'MAX_EXTENTS', dataType: oracleNumber(10) },
        { name: 'PCT_INCREASE', dataType: oracleNumber(10) },
        { name: 'BUFFER_POOL', dataType: oracleVarchar2(7) },
      ],
      [
        ...describeSegments(storage),
        ...catalog.getRecyclebin().filter(e => e.segmentBlocks !== undefined).map(e => ({
          owner: e.owner, name: e.objectName, type: e.type as 'TABLE' | 'INDEX', tablespace: e.tsName,
          usedBlocks: e.segmentBlocks!, extentBlocks: allocateExtents(e.segmentBlocks!), partition: undefined as string | undefined,
        })),
      ].map(s => {
        const blocks = s.extentBlocks.reduce((sum, b) => sum + b, 0);
        return [
          s.owner, s.name, s.partition ?? null, s.type, s.tablespace, blocks * DEFAULT_BLOCK_SIZE, blocks, s.extentBlocks.length,
          65536, 1048576, 1, 2147483645, null, 'DEFAULT',
        ];
      })
    );
  },
});
