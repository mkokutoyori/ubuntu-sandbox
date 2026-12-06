import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { columnsOf, rowsOf, type ColumnSpec } from './_columns';
import { locatePartition, locateSubpartition } from '../partitioning/PartitionRouter';

const SPEC: readonly ColumnSpec[] = [
  ['TABLE_OWNER', 'str', 128], ['TABLE_NAME', 'str', 128], ['PARTITION_NAME', 'str', 128], ['SUBPARTITION_NAME', 'str', 128], ['HIGH_VALUE', 'str', 4000], ['HIGH_VALUE_LENGTH', 'num'],
  ['PARTITION_POSITION', 'num'], ['SUBPARTITION_POSITION', 'num'], ['TABLESPACE_NAME', 'str', 30], ['PCT_FREE', 'num'], ['PCT_USED', 'num'], ['INI_TRANS', 'num'], ['MAX_TRANS', 'num'],
  ['INITIAL_EXTENT', 'num'], ['NEXT_EXTENT', 'num'], ['MIN_EXTENT', 'num'], ['MAX_EXTENT', 'num'], ['MAX_SIZE', 'num'], ['PCT_INCREASE', 'num'], ['FREELISTS', 'num'], ['FREELIST_GROUPS', 'num'],
  ['LOGGING', 'str', 3], ['COMPRESSION', 'str', 8], ['COMPRESS_FOR', 'str', 30], ['NUM_ROWS', 'num'], ['BLOCKS', 'num'], ['EMPTY_BLOCKS', 'num'], ['AVG_SPACE', 'num'], ['CHAIN_CNT', 'num'],
  ['AVG_ROW_LEN', 'num'], ['SAMPLE_SIZE', 'num'], ['LAST_ANALYZED', 'date'], ['BUFFER_POOL', 'str', 7], ['FLASH_CACHE', 'str', 7], ['CELL_FLASH_CACHE', 'str', 7], ['GLOBAL_STATS', 'str', 3],
  ['USER_STATS', 'str', 3], ['INTERVAL', 'str', 3], ['SEGMENT_CREATED', 'str', 3], ['INDEXING', 'str', 3], ['READ_ONLY', 'str', 3], ['INMEMORY', 'str', 8], ['INMEMORY_PRIORITY', 'str', 8],
  ['INMEMORY_DISTRIBUTE', 'str', 15], ['INMEMORY_COMPRESSION', 'str', 17], ['INMEMORY_DUPLICATE', 'str', 13], ['INMEMORY_SERVICE', 'str', 12], ['INMEMORY_SERVICE_NAME', 'str', 1000],
  ['CELLMEMORY', 'str', 24], ['MEMOPTIMIZE_READ', 'str', 8], ['MEMOPTIMIZE_WRITE', 'str', 8], ['HIGH_VALUE_CLOB', 'str', 4000], ['HIGH_VALUE_JSON', 'str', 4000],
];

registerView({
  name: 'DBA_TAB_SUBPARTITIONS',
  comment: 'Composite-partition table subpartitions',
  query({ storage }) {
    const objects: Record<string, string | number | null>[] = [];
    for (const table of storage.getAllTables()) {
      const partitioning = table.partitioning;
      if (!partitioning?.subpartitioning) continue;
      const populated = new Set<string>();
      for (const row of storage.getRows(table.schema, table.name)) {
        const partition = locatePartition(table, row);
        populated.add(`${partition}.${locateSubpartition(table, row, partition)}`);
      }
      partitioning.partitions.forEach((partition, partitionIndex) => {
        (partition.subpartitions ?? []).forEach((subpartition, subIndex) => {
          const created = subpartition.segmentCreated === true || populated.has(`${partitionIndex}.${subIndex}`);
          objects.push({
            TABLE_OWNER: table.schema, TABLE_NAME: table.name, PARTITION_NAME: partition.name, SUBPARTITION_NAME: subpartition.name,
            HIGH_VALUE: subpartition.highValue ?? null, HIGH_VALUE_LENGTH: subpartition.highValue?.length ?? 0,
            PARTITION_POSITION: partitionIndex + 1, SUBPARTITION_POSITION: subIndex + 1,
            TABLESPACE_NAME: subpartition.tablespace ?? partition.tablespace ?? table.tablespace ?? 'USERS', PCT_FREE: 10, INI_TRANS: 1, MAX_TRANS: 255,
            INITIAL_EXTENT: created ? 8388608 : null, NEXT_EXTENT: created ? 1048576 : null, MIN_EXTENT: created ? 1 : null,
            MAX_EXTENT: created ? 2147483645 : null, MAX_SIZE: created ? 2147483645 : null,
            LOGGING: 'YES', COMPRESSION: 'DISABLED', BUFFER_POOL: 'DEFAULT', FLASH_CACHE: 'DEFAULT', CELL_FLASH_CACHE: 'DEFAULT',
            GLOBAL_STATS: 'NO', USER_STATS: 'NO', INTERVAL: 'NO', SEGMENT_CREATED: created ? 'YES' : 'NO', INDEXING: 'ON', READ_ONLY: 'NO', INMEMORY: 'DISABLED',
            MEMOPTIMIZE_READ: 'DISABLED', MEMOPTIMIZE_WRITE: 'DISABLED',
          });
        });
      });
    }
    return queryResult(columnsOf(SPEC), rowsOf(SPEC, objects));
  },
});
