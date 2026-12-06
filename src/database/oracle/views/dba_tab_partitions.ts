import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { columnsOf, rowsOf, type ColumnSpec } from './_columns';
import { locatePartition } from '../partitioning/PartitionRouter';

const SPEC: readonly ColumnSpec[] = [
  ['TABLE_OWNER', 'str'], ['TABLE_NAME', 'str'], ['COMPOSITE', 'str', 3], ['PARTITION_NAME', 'str'], ['SUBPARTITION_COUNT', 'num'], ['HIGH_VALUE', 'str', 4000],
  ['HIGH_VALUE_LENGTH', 'num'], ['PARTITION_POSITION', 'num'], ['TABLESPACE_NAME', 'str'], ['PCT_FREE', 'num'], ['PCT_USED', 'num'], ['INI_TRANS', 'num'], ['MAX_TRANS', 'num'],
  ['INITIAL_EXTENT', 'num'], ['NEXT_EXTENT', 'num'], ['MIN_EXTENT', 'num'], ['MAX_EXTENT', 'num'], ['MAX_SIZE', 'num'], ['PCT_INCREASE', 'num'], ['FREELISTS', 'num'],
  ['FREELIST_GROUPS', 'num'], ['LOGGING', 'str', 7], ['COMPRESSION', 'str', 8], ['COMPRESS_FOR', 'str', 30], ['NUM_ROWS', 'num'], ['BLOCKS', 'num'], ['EMPTY_BLOCKS', 'num'],
  ['AVG_SPACE', 'num'], ['CHAIN_CNT', 'num'], ['AVG_ROW_LEN', 'num'], ['SAMPLE_SIZE', 'num'], ['LAST_ANALYZED', 'date'], ['BUFFER_POOL', 'str', 7], ['FLASH_CACHE', 'str', 7],
  ['CELL_FLASH_CACHE', 'str', 7], ['GLOBAL_STATS', 'str', 3], ['USER_STATS', 'str', 3], ['IS_NESTED', 'str', 3], ['PARENT_TABLE_PARTITION', 'str'], ['INTERVAL', 'str', 3],
  ['SEGMENT_CREATED', 'str', 3], ['INDEXING', 'str', 4], ['READ_ONLY', 'str', 4], ['INMEMORY', 'str', 8], ['INMEMORY_PRIORITY', 'str', 8], ['INMEMORY_DISTRIBUTE', 'str', 15],
  ['INMEMORY_COMPRESSION', 'str', 17], ['INMEMORY_DUPLICATE', 'str', 13], ['CELLMEMORY', 'str', 24], ['INMEMORY_SERVICE', 'str', 12], ['INMEMORY_SERVICE_NAME', 'str', 100],
  ['MEMOPTIMIZE_READ', 'str', 8], ['MEMOPTIMIZE_WRITE', 'str', 8], ['HIGH_VALUE_CLOB', 'str', 4000], ['HIGH_VALUE_JSON', 'str', 4000], ['SHARDED_TABLE_CHUNK_ID', 'num'],
];

registerView({
  name: 'DBA_TAB_PARTITIONS',
  comment: 'Table partitions',
  query({ storage, instance }) {
    const objects: Record<string, string | number | null>[] = [];
    for (const table of storage.getAllTables()) {
      const partitioning = table.partitioning;
      if (!partitioning) continue;
      const populated = new Set<number>();
      for (const row of storage.getRows(table.schema, table.name)) populated.add(locatePartition(table, row));
      const gathered = instance.statistics?.getPartitionStats(table.schema, table.name) ?? [];
      partitioning.partitions.forEach((partition, index) => {
        const stats = gathered[index];
        const created = partition.segmentCreated === true || populated.has(index);
        objects.push({
          TABLE_OWNER: table.schema, TABLE_NAME: table.name, COMPOSITE: partitioning.subpartitioning ? 'YES' : 'NO', PARTITION_NAME: partition.name, SUBPARTITION_COUNT: partition.subpartitions?.length ?? 0,
          HIGH_VALUE: partition.highValue ?? null, HIGH_VALUE_LENGTH: partition.highValue?.length ?? 0, PARTITION_POSITION: index + 1,
          TABLESPACE_NAME: partition.tablespace ?? table.tablespace ?? 'USERS', PCT_FREE: 10, INI_TRANS: 1, MAX_TRANS: 255,
          INITIAL_EXTENT: created ? 8388608 : null, NEXT_EXTENT: created ? 1048576 : null, MIN_EXTENT: created ? 1 : null,
          MAX_EXTENT: created ? 2147483645 : null, MAX_SIZE: created ? 2147483645 : null,
          LOGGING: 'YES', COMPRESSION: 'DISABLED', BUFFER_POOL: 'DEFAULT', FLASH_CACHE: 'DEFAULT', CELL_FLASH_CACHE: 'DEFAULT',
          NUM_ROWS: stats?.numRows ?? null, BLOCKS: stats?.blocks ?? null, EMPTY_BLOCKS: stats ? 0 : null, AVG_SPACE: stats ? 0 : null, CHAIN_CNT: stats ? 0 : null,
          AVG_ROW_LEN: stats?.avgRowLen ?? null, SAMPLE_SIZE: stats?.sampleSize ?? null, LAST_ANALYZED: stats ? stats.lastAnalyzed.toISOString() : null,
          GLOBAL_STATS: stats ? 'YES' : 'NO', USER_STATS: 'NO', IS_NESTED: 'NO', INTERVAL: partition.interval ? 'YES' : 'NO',
          SEGMENT_CREATED: created ? 'YES' : 'NO', INDEXING: 'ON', READ_ONLY: 'NO', INMEMORY: 'DISABLED',
          MEMOPTIMIZE_READ: 'DISABLED', MEMOPTIMIZE_WRITE: 'DISABLED',
        });
      });
    }
    return queryResult(columnsOf(SPEC), rowsOf(SPEC, objects));
  },
});
