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
    const firstFileOf = new Map<string, number>();
    let fileId = 1;
    for (const tablespace of storage.getAllTablespaces()) {
      firstFileOf.set(tablespace.name, fileId);
      fileId += Math.max(tablespace.datafiles.length, 0);
    }
    return queryResult(
      [
        { name: 'OWNER', dataType: oracleVarchar2(128) },
        { name: 'SEGMENT_NAME', dataType: oracleVarchar2(128) },
        { name: 'PARTITION_NAME', dataType: oracleVarchar2(128) },
        { name: 'SEGMENT_TYPE', dataType: oracleVarchar2(18) },
        { name: 'SEGMENT_SUBTYPE', dataType: oracleVarchar2(10) },
        { name: 'TABLESPACE_NAME', dataType: oracleVarchar2(30) },
        { name: 'HEADER_FILE', dataType: oracleNumber(10) },
        { name: 'HEADER_BLOCK', dataType: oracleNumber(10) },
        { name: 'BYTES', dataType: oracleNumber(20) },
        { name: 'BLOCKS', dataType: oracleNumber(20) },
        { name: 'EXTENTS', dataType: oracleNumber(10) },
        { name: 'INITIAL_EXTENT', dataType: oracleNumber(20) },
        { name: 'NEXT_EXTENT', dataType: oracleNumber(20) },
        { name: 'MIN_EXTENTS', dataType: oracleNumber(10) },
        { name: 'MAX_EXTENTS', dataType: oracleNumber(10) },
        { name: 'MAX_SIZE', dataType: oracleNumber(10) },
        { name: 'RETENTION', dataType: oracleVarchar2(7) },
        { name: 'MINRETENTION', dataType: oracleNumber(10) },
        { name: 'PCT_INCREASE', dataType: oracleNumber(10) },
        { name: 'FREELISTS', dataType: oracleNumber(10) },
        { name: 'FREELIST_GROUPS', dataType: oracleNumber(10) },
        { name: 'RELATIVE_FNO', dataType: oracleNumber(10) },
        { name: 'BUFFER_POOL', dataType: oracleVarchar2(7) },
        { name: 'FLASH_CACHE', dataType: oracleVarchar2(7) },
        { name: 'CELL_FLASH_CACHE', dataType: oracleVarchar2(7) },
        { name: 'INMEMORY', dataType: oracleVarchar2(8) },
        { name: 'INMEMORY_PRIORITY', dataType: oracleVarchar2(8) },
        { name: 'INMEMORY_DISTRIBUTE', dataType: oracleVarchar2(15) },
        { name: 'INMEMORY_DUPLICATE', dataType: oracleVarchar2(13) },
        { name: 'INMEMORY_COMPRESSION', dataType: oracleVarchar2(17) },
        { name: 'CELLMEMORY', dataType: oracleVarchar2(24) },
      ],
      [
        ...describeSegments(storage),
        ...catalog.getRecyclebin().filter(e => e.segmentBlocks !== undefined).map(e => ({
          owner: e.owner, name: e.objectName, type: e.type as 'TABLE' | 'INDEX', tablespace: e.tsName,
          usedBlocks: e.segmentBlocks!, extentBlocks: allocateExtents(e.segmentBlocks!), partition: undefined as string | undefined,
        })),
      ].map(s => {
        const blocks = s.extentBlocks.reduce((sum, b) => sum + b, 0);
        const file = firstFileOf.get(s.tablespace) ?? 1;
        return [
          s.owner, s.name, s.partition ?? null, s.type, 'ASSM', s.tablespace, file, 128, blocks * DEFAULT_BLOCK_SIZE, blocks, s.extentBlocks.length,
          storage.getTablespace(s.tablespace)?.allocationType === 'UNIFORM' ? storage.getTablespace(s.tablespace)!.initialExtent : 65536, 1048576, 1, 2147483645, 2147483645, null, null, null, null, null, file, 'DEFAULT', 'DEFAULT', 'DEFAULT',
          'DISABLED', null, null, null, null, null,
        ];
      })
    );
  },
});
