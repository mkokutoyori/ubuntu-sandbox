import { indexedTableSchemaOf } from '../../engine/storage/BaseStorage';
import { queryResult } from '../../engine/executor/ResultSet';
import { indexPartitions } from '../partitioning/IndexPartitions';
import { registerView } from './registry';
import { columnsOf, rowsOf, type ColumnSpec } from './_columns';

const SPEC: readonly ColumnSpec[] = [
  ['INDEX_OWNER', 'str'], ['INDEX_NAME', 'str'], ['COMPOSITE', 'str', 3], ['PARTITION_NAME', 'str'], ['SUBPARTITION_COUNT', 'num'], ['HIGH_VALUE', 'long'],
  ['HIGH_VALUE_LENGTH', 'num'], ['PARTITION_POSITION', 'num'], ['STATUS', 'str', 8], ['TABLESPACE_NAME', 'str'], ['PCT_FREE', 'num'], ['INI_TRANS', 'num'], ['MAX_TRANS', 'num'],
  ['INITIAL_EXTENT', 'num'], ['NEXT_EXTENT', 'num'], ['MIN_EXTENT', 'num'], ['MAX_EXTENT', 'num'], ['MAX_SIZE', 'num'], ['PCT_INCREASE', 'num'], ['FREELISTS', 'num'],
  ['FREELIST_GROUPS', 'num'], ['LOGGING', 'str', 7], ['COMPRESSION', 'str', 13], ['BLEVEL', 'num'], ['LEAF_BLOCKS', 'num'], ['DISTINCT_KEYS', 'num'],
  ['AVG_LEAF_BLOCKS_PER_KEY', 'num'], ['AVG_DATA_BLOCKS_PER_KEY', 'num'], ['CLUSTERING_FACTOR', 'num'], ['NUM_ROWS', 'num'], ['SAMPLE_SIZE', 'num'], ['LAST_ANALYZED', 'date'],
  ['BUFFER_POOL', 'str', 7], ['FLASH_CACHE', 'str', 7], ['CELL_FLASH_CACHE', 'str', 7], ['USER_STATS', 'str', 3], ['PCT_DIRECT_ACCESS', 'num'], ['GLOBAL_STATS', 'str', 3],
  ['DOMIDX_OPSTATUS', 'str', 6], ['PARAMETERS', 'str', 1000], ['INTERVAL', 'str', 3], ['SEGMENT_CREATED', 'str', 3], ['ORPHANED_ENTRIES', 'str', 3],
  ['HIGH_VALUE_CLOB', 'str', 4000], ['HIGH_VALUE_JSON', 'str', 4000],
];

registerView({
  name: 'DBA_IND_PARTITIONS',
  comment: 'Index partitions',
  query({ storage, instance }) {
    const objects: Record<string, string | number | null>[] = [];
    for (const schema of storage.getSchemas()) {
      for (const index of storage.getIndexes(schema)) {
        if (!index.local) continue;
        const table = storage.getTableMeta(indexedTableSchemaOf(index, schema), index.tableName);
        const gathered = instance.statistics?.getPartitionIndexStats(schema, index.name) ?? [];
        const partitions = indexPartitions(index, table);
        table?.partitioning?.partitions.forEach((partition, position) => {
          const created = partition.segmentCreated === true;
          const stats = gathered[position]?.stats;
          objects.push({
            INDEX_OWNER: schema, INDEX_NAME: index.name, COMPOSITE: table.partitioning?.subpartitioning ? 'YES' : 'NO', PARTITION_NAME: partitions[position].name, SUBPARTITION_COUNT: partition.subpartitions?.length ?? 0,
            HIGH_VALUE: partition.highValue ?? null, HIGH_VALUE_LENGTH: partition.highValue?.length ?? 0, PARTITION_POSITION: position + 1,
            STATUS: partition.subpartitions !== undefined ? 'N/A' : partitions[position].unusable ? 'UNUSABLE' : 'USABLE', TABLESPACE_NAME: partitions[position].tablespace ?? table.tablespace ?? 'USERS', PCT_FREE: 10, INI_TRANS: 2, MAX_TRANS: 255,
            LOGGING: 'YES', COMPRESSION: 'DISABLED', BUFFER_POOL: 'DEFAULT', FLASH_CACHE: 'DEFAULT', CELL_FLASH_CACHE: 'DEFAULT',
            BLEVEL: stats?.bLevel ?? null, LEAF_BLOCKS: stats?.leafBlocks ?? null, DISTINCT_KEYS: stats?.distinctKeys ?? null,
            AVG_LEAF_BLOCKS_PER_KEY: stats?.avgLeafBlocksPerKey ?? null, AVG_DATA_BLOCKS_PER_KEY: stats?.avgDataBlocksPerKey ?? null,
            CLUSTERING_FACTOR: stats?.clusterFactor ?? null, NUM_ROWS: stats?.numRows ?? null, SAMPLE_SIZE: stats?.sampleSize ?? null,
            LAST_ANALYZED: stats ? stats.lastAnalyzed.toISOString() : null,
            USER_STATS: 'NO', GLOBAL_STATS: stats ? 'YES' : 'NO', INTERVAL: partition.interval ? 'YES' : 'NO', SEGMENT_CREATED: created ? 'YES' : 'NO',
          });
        });
      }
    }
    return queryResult(columnsOf(SPEC), rowsOf(SPEC, objects));
  },
});
