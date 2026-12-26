import { indexedTableSchemaOf } from '../../engine/storage/BaseStorage';
import { queryResult } from '../../engine/executor/ResultSet';
import { subpartitionUnusable } from '../partitioning/IndexPartitions';
import { registerView } from './registry';
import { columnsOf, rowsOf, type ColumnSpec } from './_columns';

const SPEC: readonly ColumnSpec[] = [
  ['INDEX_OWNER', 'str', 128], ['INDEX_NAME', 'str', 128], ['PARTITION_NAME', 'str', 128], ['SUBPARTITION_NAME', 'str', 128], ['HIGH_VALUE', 'long'], ['HIGH_VALUE_LENGTH', 'num'],
  ['PARTITION_POSITION', 'num'], ['SUBPARTITION_POSITION', 'num'], ['STATUS', 'str', 8], ['TABLESPACE_NAME', 'str', 30], ['PCT_FREE', 'num'], ['INI_TRANS', 'num'], ['MAX_TRANS', 'num'],
  ['INITIAL_EXTENT', 'num'], ['NEXT_EXTENT', 'num'], ['MIN_EXTENT', 'num'], ['MAX_EXTENT', 'num'], ['MAX_SIZE', 'num'], ['PCT_INCREASE', 'num'], ['FREELISTS', 'num'], ['FREELIST_GROUPS', 'num'],
  ['LOGGING', 'str', 3], ['COMPRESSION', 'str', 13], ['BLEVEL', 'num'], ['LEAF_BLOCKS', 'num'], ['DISTINCT_KEYS', 'num'], ['AVG_LEAF_BLOCKS_PER_KEY', 'num'], ['AVG_DATA_BLOCKS_PER_KEY', 'num'],
  ['CLUSTERING_FACTOR', 'num'], ['NUM_ROWS', 'num'], ['SAMPLE_SIZE', 'num'], ['LAST_ANALYZED', 'date'], ['BUFFER_POOL', 'str', 7], ['FLASH_CACHE', 'str', 7], ['CELL_FLASH_CACHE', 'str', 7],
  ['USER_STATS', 'str', 3], ['GLOBAL_STATS', 'str', 3], ['INTERVAL', 'str', 3], ['SEGMENT_CREATED', 'str', 3], ['DOMIDX_OPSTATUS', 'str', 6], ['PARAMETERS', 'str', 1000],
  ['HIGH_VALUE_CLOB', 'str', 4000], ['HIGH_VALUE_JSON', 'str', 4000],
];

registerView({
  name: 'DBA_IND_SUBPARTITIONS',
  comment: 'Index subpartitions',
  query({ storage }) {
    const objects: Record<string, string | number | null>[] = [];
    for (const schema of storage.getSchemas()) {
      for (const index of storage.getIndexes(schema)) {
        if (!index.local) continue;
        const table = storage.getTableMeta(indexedTableSchemaOf(index, schema), index.tableName);
        table?.partitioning?.partitions.forEach((partition, partitionIndex) => {
          (partition.subpartitions ?? []).forEach((subpartition, subIndex) => {
            objects.push({
              INDEX_OWNER: schema, INDEX_NAME: index.name, PARTITION_NAME: partition.name, SUBPARTITION_NAME: subpartition.name,
              HIGH_VALUE: subpartition.highValue ?? null, HIGH_VALUE_LENGTH: subpartition.highValue?.length ?? 0,
              PARTITION_POSITION: partitionIndex + 1, SUBPARTITION_POSITION: subIndex + 1,
              STATUS: subpartitionUnusable(index, partition, subpartition) ? 'UNUSABLE' : 'USABLE', TABLESPACE_NAME: subpartition.tablespace ?? partition.tablespace ?? table.tablespace ?? 'USERS',
              PCT_FREE: 10, INI_TRANS: 2, MAX_TRANS: 255, LOGGING: 'YES', COMPRESSION: 'DISABLED', BUFFER_POOL: 'DEFAULT', FLASH_CACHE: 'DEFAULT', CELL_FLASH_CACHE: 'DEFAULT',
              USER_STATS: 'NO', GLOBAL_STATS: 'NO', INTERVAL: 'NO', SEGMENT_CREATED: subpartition.segmentCreated === true ? 'YES' : 'NO',
            });
          });
        });
      }
    }
    return queryResult(columnsOf(SPEC), rowsOf(SPEC, objects));
  },
});
