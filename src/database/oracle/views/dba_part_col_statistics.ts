import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { columnsOf, rowsOf, type ColumnSpec } from './_columns';

const SPEC: readonly ColumnSpec[] = [
  ['OWNER', 'str'], ['TABLE_NAME', 'str'], ['PARTITION_NAME', 'str'], ['COLUMN_NAME', 'str'], ['NUM_DISTINCT', 'num'], ['LOW_VALUE', 'str', 1000], ['HIGH_VALUE', 'str', 1000],
  ['DENSITY', 'num'], ['NUM_NULLS', 'num'], ['NUM_BUCKETS', 'num'], ['SAMPLE_SIZE', 'num'], ['LAST_ANALYZED', 'date'], ['GLOBAL_STATS', 'str', 3], ['USER_STATS', 'str', 3],
  ['NOTES', 'str', 99], ['AVG_COL_LEN', 'num'], ['HISTOGRAM', 'str', 15],
];

registerView({
  name: 'DBA_PART_COL_STATISTICS',
  comment: 'Column statistics of the partitions of partitioned tables',
  query({ storage, instance }) {
    const objects: Record<string, string | number | null>[] = [];
    for (const table of storage.getAllTables()) {
      for (const { partitionName, stats } of instance.statistics?.getPartitionColumnStats(table.schema, table.name) ?? []) {
        objects.push({
          OWNER: table.schema, TABLE_NAME: table.name, PARTITION_NAME: partitionName, COLUMN_NAME: stats.columnName,
          NUM_DISTINCT: stats.numDistinct, LOW_VALUE: stats.lowValue, HIGH_VALUE: stats.highValue, DENSITY: stats.density, NUM_NULLS: stats.numNulls,
          NUM_BUCKETS: stats.numBuckets, SAMPLE_SIZE: stats.sampleSize, LAST_ANALYZED: stats.lastAnalyzed.toISOString(), GLOBAL_STATS: 'YES', USER_STATS: 'NO',
          NOTES: '', AVG_COL_LEN: stats.avgColLen, HISTOGRAM: stats.histogram,
        });
      }
    }
    return queryResult(columnsOf(SPEC), rowsOf(SPEC, objects));
  },
});
