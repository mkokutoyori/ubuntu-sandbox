import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'DBA_TAB_COL_STATISTICS',
  comment: 'Columns of user tables, views and clusters statistics',
  query({ storage, instance }) {
    const byKey = new Map<string, ReturnType<NonNullable<typeof instance.statistics>['getAllColumnStats']>[number]>();
    for (const c of instance.statistics?.getAllColumnStats() ?? []) byKey.set(`${c.owner}.${c.tableName}.${c.columnName}`, c);
    const rows: (string | number | null)[][] = [];
    for (const t of storage.getAllTables()) {
      for (const c of t.columns) {
        const s = byKey.get(`${t.schema}.${t.name}.${c.name.toUpperCase()}`);
        if (!s) continue;
        rows.push([
          s.owner, s.tableName, s.columnName, s.numDistinct, s.lowValue, s.highValue, s.density, s.numNulls,
          s.numBuckets, s.lastAnalyzed.toISOString(), s.sampleSize, s.analyzed ? 'NO' : 'YES', 'NO', '', s.analyzed ? Math.max(0, s.avgColLen - 1) : s.avgColLen, s.histogram, 'SHARED',
        ]);
      }
    }
    return queryResult(
      [
        col.str('OWNER', 128),
        col.str('TABLE_NAME', 128),
        col.str('COLUMN_NAME', 128),
        col.num('NUM_DISTINCT'),
        col.str('LOW_VALUE', 2000),
        col.str('HIGH_VALUE', 2000),
        col.num('DENSITY'),
        col.num('NUM_NULLS'),
        col.num('NUM_BUCKETS'),
        col.date('LAST_ANALYZED'),
        col.num('SAMPLE_SIZE'),
        col.str('GLOBAL_STATS', 3),
        col.str('USER_STATS', 3),
        col.str('NOTES', 99),
        col.num('AVG_COL_LEN'),
        col.str('HISTOGRAM', 15),
        col.str('SCOPE', 7),
      ],
      rows,
    );
  },
});
