/**
 * DBA_TAB_STATISTICS — table optimizer statistics, the 29 columns of Oracle Database Free 23.26.4.
 * A table never analyzed has a row with empty statistics.
 */

import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'DBA_TAB_STATISTICS',
  comment: 'Table statistics',
  query({ storage, instance }) {
    const stats = instance.statistics;
    const rows: (string | number | null)[][] = [];
    for (const t of storage.getAllTables()) {
      const s = stats?.getTableStats(t.schema, t.name);
      const stale = s ? (stats?.isStale(t.schema, t.name) ? 'YES' : 'NO') : null;
      const partitions = s ? stats?.getPartitionStats(t.schema, t.name) ?? [] : [];
      rows.push([
        t.schema, t.name, null, null, null, null, 'TABLE',
        s?.numRows ?? null, s?.blocks ?? null, s?.emptyBlocks ?? null, s?.avgSpace ?? null, s?.chainCount ?? null, s?.avgRowLen ?? null,
        null, null, null, null, null, null, null, null,
        s?.sampleSize ?? null, s ? s.lastAnalyzed.toISOString() : null,
        s ? 'YES' : 'NO', 'NO', stats?.lockedStattype(t.schema, t.name) ?? null, stale, '', 'SHARED',
      ]);
      for (const p of partitions) {
        rows.push([
          t.schema, t.name, p.partitionName, p.position, null, null, 'PARTITION',
          p.numRows, p.blocks, 0, 0, 0, p.avgRowLen,
          null, null, null, null, null, null, null, null,
          p.sampleSize, p.lastAnalyzed.toISOString(),
          'YES', 'NO', stats?.lockedStattype(t.schema, t.name) ?? null, stale, '', 'SHARED',
        ]);
      }
    }
    return queryResult(
      [
        col.str('OWNER', 128),
        col.str('TABLE_NAME', 128),
        col.str('PARTITION_NAME', 128),
        col.num('PARTITION_POSITION'),
        col.str('SUBPARTITION_NAME', 128),
        col.num('SUBPARTITION_POSITION'),
        col.str('OBJECT_TYPE', 12),
        col.num('NUM_ROWS'),
        col.num('BLOCKS'),
        col.num('EMPTY_BLOCKS'),
        col.num('AVG_SPACE'),
        col.num('CHAIN_CNT'),
        col.num('AVG_ROW_LEN'),
        col.num('AVG_SPACE_FREELIST_BLOCKS'),
        col.num('NUM_FREELIST_BLOCKS'),
        col.num('AVG_CACHED_BLOCKS'),
        col.num('AVG_CACHE_HIT_RATIO'),
        col.num('IM_IMCU_COUNT'),
        col.num('IM_BLOCK_COUNT'),
        col.date('IM_STAT_UPDATE_TIME'),
        col.num('SCAN_RATE'),
        col.num('SAMPLE_SIZE'),
        col.date('LAST_ANALYZED'),
        col.str('GLOBAL_STATS', 3),
        col.str('USER_STATS', 3),
        col.str('STATTYPE_LOCKED', 5),
        col.str('STALE_STATS', 7),
        col.str('NOTES', 25),
        col.str('SCOPE', 7),
      ],
      rows,
    );
  },
});
