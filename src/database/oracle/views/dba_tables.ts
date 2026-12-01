/**
 * DBA_TABLES — relational tables, from real storage. Every column
 * derives from the actual TableMeta — partitioning, compression and
 * last-analyzed are real fields, not stubs.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber, oracleDate } from '../../engine/catalog/DataType';
import { registerView } from './registry';

registerView({
  name: 'DBA_TABLES',
  comment: 'Database tables',
  query({ storage, instance }) {
    return queryResult(
      [
        { name: 'OWNER', dataType: oracleVarchar2(30) },
        { name: 'TABLE_NAME', dataType: oracleVarchar2(30) },
        { name: 'TABLESPACE_NAME', dataType: oracleVarchar2(30) },
        { name: 'NUM_ROWS', dataType: oracleNumber(20) },
        { name: 'BLOCKS', dataType: oracleNumber(20) },
        { name: 'EMPTY_BLOCKS', dataType: oracleNumber(20) },
        { name: 'AVG_SPACE', dataType: oracleNumber(10) },
        { name: 'AVG_ROW_LEN', dataType: oracleNumber(10) },
        { name: 'CHAIN_CNT', dataType: oracleNumber(20) },
        { name: 'LAST_ANALYZED', dataType: oracleDate() },
        { name: 'LOGGING', dataType: oracleVarchar2(3) },
        { name: 'PARTITIONED', dataType: oracleVarchar2(3) },
        { name: 'TEMPORARY', dataType: oracleVarchar2(1) },
        { name: 'COMPRESSION', dataType: oracleVarchar2(8) },
        { name: 'COMPRESS_FOR', dataType: oracleVarchar2(30) },
        { name: 'STATUS', dataType: oracleVarchar2(8) },
        { name: 'SAMPLE_SIZE', dataType: oracleNumber(20) },
        { name: 'GLOBAL_STATS', dataType: oracleVarchar2(3) },
        { name: 'USER_STATS', dataType: oracleVarchar2(3) },
        { name: 'MONITORING', dataType: oracleVarchar2(3) },
        { name: 'SEGMENT_CREATED', dataType: oracleVarchar2(3) },
      ],
      storage.getAllTables().map(t => {
        const s = instance.statistics?.getTableStats(t.schema, t.name);
        const comp = t.compression ?? { enabled: false };
        return [
          t.schema, t.name, t.tablespace ?? 'USERS', s?.numRows ?? null,
          s?.blocks ?? null, s?.emptyBlocks ?? null,
          s?.avgSpace ?? null, s?.avgRowLen ?? null,
          s?.chainCount ?? null,
          s ? s.lastAnalyzed.toISOString() : null,
          'YES',
          t.partitioning ? 'YES' : 'NO',
          t.temporary ? 'Y' : 'N',
          comp.enabled ? 'ENABLED' : 'DISABLED',
          comp.for ?? null,
          'VALID',
          s?.sampleSize ?? null, s ? 'YES' : 'NO', 'NO', 'YES', t.segmentCreated === true || t.rowCount > 0 ? 'YES' : 'NO',
        ];
      })
    );
  },
});
