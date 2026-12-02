/**
 * DBA_INDEXES — indexes, from real storage.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber, oracleDate } from '../../engine/catalog/DataType';
import { registerView } from './registry';

registerView({
  name: 'DBA_INDEXES',
  comment: 'Indexes',
  query({ storage, instance }) {
    const rows: (string | number | null)[][] = [];
    const analyzed = new Map((instance.statistics?.getAllIndexStats() ?? []).map(s => [`${s.owner}.${s.indexName}`, s]));
    for (const schema of storage.getSchemas()) {
      for (const idx of storage.getIndexes(schema)) {
        const isFunctionBased = idx.expressions?.some(e => e !== null) ?? false;
        // 19c index types: NORMAL, BITMAP, NORMAL/REV (descending), FUNCTION-BASED NORMAL / BITMAP, IOT - TOP, CLUSTER.
        const indexType = idx.bitmap
          ? (isFunctionBased ? 'FUNCTION-BASED BITMAP' : 'BITMAP')
          : (isFunctionBased ? 'FUNCTION-BASED NORMAL' : 'NORMAL');
        const s = analyzed.get(`${schema}.${idx.name}`);
        rows.push([schema, idx.name, idx.tableName, idx.unique ? 'UNIQUE' : 'NONUNIQUE', idx.local ? 'N/A' : idx.unusable === true ? 'UNUSABLE' : 'VALID', indexType,
          s?.bLevel ?? null, s?.leafBlocks ?? null, s?.distinctKeys ?? null, s?.avgLeafBlocksPerKey ?? null, s?.avgDataBlocksPerKey ?? null,
          s?.clusterFactor ?? null, s?.numRows ?? null, s?.sampleSize ?? null, s ? s.lastAnalyzed.toISOString() : null, s ? 'YES' : 'NO', 'NO']);
      }
    }
    return queryResult(
      [
        { name: 'OWNER', dataType: oracleVarchar2(30) },
        { name: 'INDEX_NAME', dataType: oracleVarchar2(30) },
        { name: 'TABLE_NAME', dataType: oracleVarchar2(30) },
        { name: 'UNIQUENESS', dataType: oracleVarchar2(9) },
        { name: 'STATUS', dataType: oracleVarchar2(8) },
        { name: 'INDEX_TYPE', dataType: oracleVarchar2(27) },
        { name: 'BLEVEL', dataType: oracleNumber(10) },
        { name: 'LEAF_BLOCKS', dataType: oracleNumber(10) },
        { name: 'DISTINCT_KEYS', dataType: oracleNumber(10) },
        { name: 'AVG_LEAF_BLOCKS_PER_KEY', dataType: oracleNumber(10) },
        { name: 'AVG_DATA_BLOCKS_PER_KEY', dataType: oracleNumber(10) },
        { name: 'CLUSTERING_FACTOR', dataType: oracleNumber(10) },
        { name: 'NUM_ROWS', dataType: oracleNumber(10) },
        { name: 'SAMPLE_SIZE', dataType: oracleNumber(10) },
        { name: 'LAST_ANALYZED', dataType: oracleDate() },
        { name: 'GLOBAL_STATS', dataType: oracleVarchar2(3) },
        { name: 'USER_STATS', dataType: oracleVarchar2(3) },
      ],
      rows
    );
  },
});
