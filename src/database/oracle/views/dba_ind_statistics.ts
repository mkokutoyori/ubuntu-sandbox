/**
 * DBA_IND_STATISTICS — per-index statistics, the 25 columns of Oracle Database Free 23.26.4.
 * An index never analyzed has a row with empty statistics.
 */

import { indexedTableSchemaOf } from '../../engine/storage/BaseStorage';
import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'DBA_IND_STATISTICS',
  comment: 'Per-index statistics',
  query({ storage, instance }) {
    const stats = instance.statistics?.getAllIndexStats() ?? [];
    const byKey = new Map<string, typeof stats[number]>();
    for (const s of stats) byKey.set(`${s.owner}.${s.indexName}`, s);
    const rows: (string | number | null)[][] = [];
    for (const schema of storage.getSchemas()) {
      for (const idx of storage.getIndexes(schema)) {
        const tableOwner = indexedTableSchemaOf(idx, schema);
        const s = byKey.get(`${schema}.${idx.name}`);
        const stale = s && instance.statistics?.getTableStats(tableOwner, idx.tableName) ? (instance.statistics.isStale(tableOwner, idx.tableName) ? 'YES' : 'NO') : null;
        for (const p of instance.statistics?.getPartitionIndexStats(schema, idx.name) ?? []) {
          rows.push([
            schema, idx.name, tableOwner, idx.tableName, p.partitionName, p.position, null, null, 'PARTITION',
            p.stats.bLevel, p.stats.leafBlocks, p.stats.distinctKeys, p.stats.avgLeafBlocksPerKey, p.stats.avgDataBlocksPerKey,
            p.stats.clusterFactor, p.stats.numRows, null, null, p.stats.sampleSize, p.stats.lastAnalyzed.toISOString(),
            'YES', 'NO', null, stale, 'SHARED',
          ]);
        }
        rows.push([
          schema, idx.name, tableOwner, idx.tableName, null, null, null, null, 'INDEX',
          s?.bLevel ?? null, s?.leafBlocks ?? null, s?.distinctKeys ?? null, s?.avgLeafBlocksPerKey ?? null,
          s?.avgDataBlocksPerKey ?? null, s?.clusterFactor ?? null, s?.numRows ?? null, null, null,
          s?.sampleSize ?? null, s ? s.lastAnalyzed.toISOString() : null,
          s ? 'YES' : 'NO', 'NO', null, stale, 'SHARED',
        ]);
      }
    }
    return queryResult(
      [
        col.str('OWNER', 128),
        col.str('INDEX_NAME', 128),
        col.str('TABLE_OWNER', 128),
        col.str('TABLE_NAME', 128),
        col.str('PARTITION_NAME', 128),
        col.num('PARTITION_POSITION'),
        col.str('SUBPARTITION_NAME', 128),
        col.num('SUBPARTITION_POSITION'),
        col.str('OBJECT_TYPE', 12),
        col.num('BLEVEL'),
        col.num('LEAF_BLOCKS'),
        col.num('DISTINCT_KEYS'),
        col.num('AVG_LEAF_BLOCKS_PER_KEY'),
        col.num('AVG_DATA_BLOCKS_PER_KEY'),
        col.num('CLUSTERING_FACTOR'),
        col.num('NUM_ROWS'),
        col.num('AVG_CACHED_BLOCKS'),
        col.num('AVG_CACHE_HIT_RATIO'),
        col.num('SAMPLE_SIZE'),
        col.date('LAST_ANALYZED'),
        col.str('GLOBAL_STATS', 3),
        col.str('USER_STATS', 3),
        col.str('STATTYPE_LOCKED', 5),
        col.str('STALE_STATS', 3),
        col.str('SCOPE', 7),
      ],
      rows,
    );
  },
});
