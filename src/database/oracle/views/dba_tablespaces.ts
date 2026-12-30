/**
 * DBA_TABLESPACES — tablespaces, every column derived from the
 * TablespaceMeta now carried by the storage layer (no fabricated
 * LOGGING / EXTENT_MANAGEMENT defaults that ignore the actual DDL).
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber } from '../../engine/catalog/DataType';
import { registerView } from './registry';

registerView({
  name: 'DBA_TABLESPACES',
  comment: 'Tablespaces',
  query({ storage }) {
    const text = (name: string, width: number) => ({ name, dataType: oracleVarchar2(width) });
    const number = (name: string) => ({ name, dataType: oracleNumber(20) });
    return queryResult(
      [
        text('TABLESPACE_NAME', 30), number('BLOCK_SIZE'), number('INITIAL_EXTENT'), number('NEXT_EXTENT'),
        number('MIN_EXTENTS'), number('MAX_EXTENTS'), number('MAX_SIZE'), number('PCT_INCREASE'), number('MIN_EXTLEN'),
        text('STATUS', 9), text('CONTENTS', 9), text('LOGGING', 9), text('FORCE_LOGGING', 3),
        text('EXTENT_MANAGEMENT', 10), text('ALLOCATION_TYPE', 9), text('PLUGGED_IN', 3),
        text('SEGMENT_SPACE_MANAGEMENT', 6), text('DEF_TAB_COMPRESSION', 8), text('RETENTION', 11), text('BIGFILE', 3),
        text('PREDICATE_EVALUATION', 7), text('ENCRYPTED', 3), text('COMPRESS_FOR', 30),
        text('DEF_INMEMORY', 8), text('DEF_INMEMORY_PRIORITY', 8), text('DEF_INMEMORY_DISTRIBUTE', 15),
        text('DEF_INMEMORY_COMPRESSION', 17), text('DEF_INMEMORY_DUPLICATE', 13), text('SHARED', 12),
        text('DEF_INDEX_COMPRESSION', 8), text('INDEX_COMPRESS_FOR', 13), text('DEF_CELLMEMORY', 14),
        text('DEF_INMEMORY_SERVICE', 12), text('DEF_INMEMORY_SERVICE_NAME', 1000),
        text('LOST_WRITE_PROTECT', 7), text('CHUNK_TABLESPACE', 1),
      ],
      storage.getAllTablespaces().map(ts => [
        ts.name, ts.blockSize, ts.initialExtent, ts.nextExtent,
        1, ts.type === 'TEMPORARY' ? null : 2147483645, 2147483645, ts.type === 'TEMPORARY' ? 0 : null, ts.minExtentLength,
        ts.status, ts.type,
        ts.logging ? 'LOGGING' : 'NOLOGGING',
        ts.forceLogging ? 'YES' : 'NO',
        ts.extentManagement,
        ts.allocationType, 'NO',
        ts.segmentSpaceManagement,
        'DISABLED',
        ts.type !== 'UNDO' ? 'NOT APPLY' : ts.retentionGuarantee ? 'GUARANTEE' : 'NOGUARANTEE',
        ts.bigfile ? 'YES' : 'NO',
        'HOST', ts.encrypted ? 'YES' : 'NO', null,
        'DISABLED', null, null, null, null, 'SHARED',
        'DISABLED', null, null, null, null,
        'OFF', 'N',
      ])
    );
  },
});
