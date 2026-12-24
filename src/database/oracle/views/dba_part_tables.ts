import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { columnsOf, rowsOf, type ColumnSpec } from './_columns';

const SPEC: readonly ColumnSpec[] = [
  ['OWNER', 'str'], ['TABLE_NAME', 'str'], ['PARTITIONING_TYPE', 'str', 9], ['SUBPARTITIONING_TYPE', 'str', 9], ['PARTITION_COUNT', 'num'], ['DEF_SUBPARTITION_COUNT', 'num'],
  ['PARTITIONING_KEY_COUNT', 'num'], ['SUBPARTITIONING_KEY_COUNT', 'num'], ['STATUS', 'str', 8], ['DEF_TABLESPACE_NAME', 'str'], ['DEF_PCT_FREE', 'num'], ['DEF_PCT_USED', 'num'],
  ['DEF_INI_TRANS', 'num'], ['DEF_MAX_TRANS', 'num'], ['DEF_INITIAL_EXTENT', 'str', 40], ['DEF_NEXT_EXTENT', 'str', 40], ['DEF_MIN_EXTENTS', 'str', 40], ['DEF_MAX_EXTENTS', 'str', 40],
  ['DEF_MAX_SIZE', 'str', 40], ['DEF_PCT_INCREASE', 'str', 40], ['DEF_FREELISTS', 'num'], ['DEF_FREELIST_GROUPS', 'num'], ['DEF_LOGGING', 'str', 7], ['DEF_COMPRESSION', 'str', 8],
  ['DEF_COMPRESS_FOR', 'str', 30], ['DEF_BUFFER_POOL', 'str', 7], ['DEF_FLASH_CACHE', 'str', 7], ['DEF_CELL_FLASH_CACHE', 'str', 7], ['REF_PTN_CONSTRAINT_NAME', 'str'],
  ['INTERVAL', 'str', 1000], ['AUTOLIST', 'str', 3], ['INTERVAL_SUBPARTITION', 'str', 1000], ['AUTOLIST_SUBPARTITION', 'str', 3], ['IS_NESTED', 'str', 3], ['DEF_SEGMENT_CREATION', 'str', 4],
  ['DEF_INDEXING', 'str', 3], ['DEF_INMEMORY', 'str', 8], ['DEF_INMEMORY_PRIORITY', 'str', 8], ['DEF_INMEMORY_DISTRIBUTE', 'str', 15], ['DEF_INMEMORY_COMPRESSION', 'str', 17],
  ['DEF_INMEMORY_DUPLICATE', 'str', 13], ['DEF_READ_ONLY', 'str', 3], ['DEF_CELLMEMORY', 'str', 24], ['DEF_INMEMORY_SERVICE', 'str', 12], ['DEF_INMEMORY_SERVICE_NAME', 'str', 100], ['AUTO', 'str', 3],
];

registerView({
  name: 'DBA_PART_TABLES',
  comment: 'Partitioned tables',
  query({ storage }) {
    const objects: Record<string, string | number | null>[] = [];
    for (const table of storage.getAllTables()) {
      const partitioning = table.partitioning;
      if (!partitioning) continue;
      const interval = partitioning.type === 'RANGE' && partitioning.interval ? partitioning.interval : null;
      objects.push({
        OWNER: table.schema, TABLE_NAME: table.name, PARTITIONING_TYPE: partitioning.type, SUBPARTITIONING_TYPE: partitioning.subpartitioning?.type ?? 'NONE',
        PARTITION_COUNT: interval ? 1048575 : partitioning.partitions.length, DEF_SUBPARTITION_COUNT: partitioning.subpartitioning ? (partitioning.subpartitioning.template?.length ?? partitioning.subpartitioning.count) : 0,
        PARTITIONING_KEY_COUNT: partitioning.columns.length, SUBPARTITIONING_KEY_COUNT: partitioning.subpartitioning?.columns.length ?? 0, STATUS: 'VALID',
        DEF_TABLESPACE_NAME: table.tablespace ?? 'USERS', DEF_PCT_FREE: 10, DEF_INI_TRANS: 1, DEF_MAX_TRANS: 255,
        DEF_INITIAL_EXTENT: 'DEFAULT', DEF_NEXT_EXTENT: 'DEFAULT', DEF_MIN_EXTENTS: 'DEFAULT', DEF_MAX_EXTENTS: 'DEFAULT', DEF_MAX_SIZE: 'DEFAULT', DEF_PCT_INCREASE: 'DEFAULT',
        DEF_LOGGING: 'NONE', DEF_COMPRESSION: 'NONE', DEF_BUFFER_POOL: 'DEFAULT', DEF_FLASH_CACHE: 'DEFAULT', DEF_CELL_FLASH_CACHE: 'DEFAULT',
        INTERVAL: interval ? interval.replace(/\s+/g, '').toUpperCase() : null, AUTOLIST: 'NO', AUTOLIST_SUBPARTITION: 'NO', IS_NESTED: 'NO', DEF_SEGMENT_CREATION: 'NONE', DEF_INDEXING: 'ON', DEF_INMEMORY: 'NONE', DEF_READ_ONLY: 'NO', AUTO: 'NO',
      });
    }
    return queryResult(columnsOf(SPEC), rowsOf(SPEC, objects));
  },
});
