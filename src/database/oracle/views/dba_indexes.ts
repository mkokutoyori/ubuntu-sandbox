/**
 * DBA_INDEXES — indexes, from real storage.
 */

import { durationOf } from '../temporary/PrivateTemporaryTables';
import { indexedTableSchemaOf } from '../../engine/storage/BaseStorage';
import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber, oracleDate } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import { isComputedKey } from '../indexes/IndexColumns';
import type { IndexMeta } from '../../engine/storage/BaseStorage';

const FUNCTION_BASED = (idx: IndexMeta): boolean => (idx.expressions?.some(isComputedKey) ?? false) || (idx.descending?.some(d => d) ?? false);

function indexTypeOf(idx: IndexMeta): string {
  if (idx.iotTop) return 'IOT - TOP';
  if (idx.onCluster) return 'CLUSTER';
  const base = idx.bitmap ? 'BITMAP' : idx.reverse ? 'NORMAL/REV' : 'NORMAL';
  return FUNCTION_BASED(idx) ? `FUNCTION-BASED ${idx.bitmap ? 'BITMAP' : 'NORMAL'}` : base;
}

registerView({
  name: 'DBA_INDEXES',
  comment: 'Indexes',
  query({ storage, instance, catalog }) {
    const lobIndexNames = new Set<string>();
    const rows: (string | number | null)[][] = [];
    const analyzed = new Map((instance.statistics?.getAllIndexStats() ?? []).map(s => [`${s.owner}.${s.indexName}`, s]));
    for (const schema of storage.getSchemas()) {
      const keyIndexes = new Set(storage.getAllTables().flatMap(t => t.constraints.filter(c => (c.type === 'PRIMARY_KEY' || c.type === 'UNIQUE') && (c.indexOwner ?? t.schema) === schema).map(c => c.indexName ?? c.name)));
      const lobIndexes: IndexMeta[] = [];
      for (const table of storage.getAllTables().filter(t => t.schema === schema)) {
        table.columns.forEach((column, position) => {
          if (!['CLOB', 'BLOB', 'NCLOB'].includes((column.dataType.name ?? '').toUpperCase())) return;
          const name = `SYS_IL${String(catalog.objectIdOf(schema, table.name) ?? 0).padStart(10, '0')}C${String(position + 1).padStart(5, '0')}$$`;
          lobIndexNames.add(name);
          lobIndexes.push({ name, tableName: table.name, columns: [column.name], unique: true });
        });
      }
      for (const idx of [...storage.getIndexes(schema), ...lobIndexes]) {
        const tableOwner = indexedTableSchemaOf(idx, schema);
        const table = storage.getTableMeta(tableOwner, idx.tableName);
        const s = analyzed.get(`${schema}.${idx.name}`);
        const allocated = table?.segmentCreated !== false;
        const freelists = !idx.local && allocated && storage.usesFreelists(idx.tablespace ?? table?.tablespace ?? 'USERS') ? 1 : null;
        const generated = lobIndexNames.has(idx.name) || ((idx.nestedKey || keyIndexes.has(idx.name)) && /^SYS_C\d+$/.test(idx.name));
        rows.push([
          schema, idx.name, lobIndexNames.has(idx.name) ? 'LOB' : indexTypeOf(idx), null, tableOwner, idx.tableName, idx.onCluster ? 'CLUSTER' : 'TABLE', idx.unique || idx.nestedKey ? 'UNIQUE' : 'NONUNIQUE',
          idx.compressPrefix !== undefined ? 'ENABLED' : 'DISABLED', idx.compressPrefix ?? null, idx.local ? null : idx.tablespace ?? table?.tablespace ?? 'USERS',
          idx.initTrans ?? 2, idx.maxTrans ?? 255, allocated ? 65536 : null, allocated ? 1048576 : null, allocated ? 1 : null, allocated ? 2147483645 : null, null, null, null, freelists, freelists, idx.pctFree ?? 10,
          idx.logging === false ? 'NO' : 'YES', s?.bLevel ?? null, s?.leafBlocks ?? (lobIndexNames.has(idx.name) ? 0 : null), s?.distinctKeys ?? null, s?.avgLeafBlocksPerKey ?? null, s?.avgDataBlocksPerKey ?? null,
          s?.clusterFactor ?? null, idx.local ? 'N/A' : idx.unusable === true ? 'UNUSABLE' : 'VALID', s?.numRows ?? null, s?.sampleSize ?? null, s ? s.lastAnalyzed.toISOString() : null,
          idx.parallel === undefined ? '1' : idx.parallel === 0 ? 'DEFAULT' : String(idx.parallel), '1', idx.local ? 'YES' : 'NO', table?.temporary ? 'Y' : 'N', generated ? 'Y' : 'N', 'N', 'DEFAULT', 'DEFAULT', 'DEFAULT', 'NO', durationOf(table), null, null, null, null,
          s ? 'YES' : 'NO', null, null, FUNCTION_BASED(idx) ? 'ENABLED' : null, 'NO', 'NO', 'NO', idx.visible === false ? 'INVISIBLE' : 'VISIBLE', null,
          allocated ? 'YES' : 'NO', 'NO', 'FULL', 'NO', keyIndexes.has(idx.name) ? 'YES' : 'NO',
        ]);
      }
    }
    return queryResult(
      [
        { name: 'OWNER', dataType: oracleVarchar2(128) },
        { name: 'INDEX_NAME', dataType: oracleVarchar2(128) },
        { name: 'INDEX_TYPE', dataType: oracleVarchar2(27) },
        { name: 'INDEX_SUBTYPE', dataType: oracleVarchar2(30) },
        { name: 'TABLE_OWNER', dataType: oracleVarchar2(128) },
        { name: 'TABLE_NAME', dataType: oracleVarchar2(128) },
        { name: 'TABLE_TYPE', dataType: oracleVarchar2(11) },
        { name: 'UNIQUENESS', dataType: oracleVarchar2(9) },
        { name: 'COMPRESSION', dataType: oracleVarchar2(13) },
        { name: 'PREFIX_LENGTH', dataType: oracleNumber() },
        { name: 'TABLESPACE_NAME', dataType: oracleVarchar2(30) },
        { name: 'INI_TRANS', dataType: oracleNumber() },
        { name: 'MAX_TRANS', dataType: oracleNumber() },
        { name: 'INITIAL_EXTENT', dataType: oracleNumber() },
        { name: 'NEXT_EXTENT', dataType: oracleNumber() },
        { name: 'MIN_EXTENTS', dataType: oracleNumber() },
        { name: 'MAX_EXTENTS', dataType: oracleNumber() },
        { name: 'PCT_INCREASE', dataType: oracleNumber() },
        { name: 'PCT_THRESHOLD', dataType: oracleNumber() },
        { name: 'INCLUDE_COLUMN', dataType: oracleNumber() },
        { name: 'FREELISTS', dataType: oracleNumber() },
        { name: 'FREELIST_GROUPS', dataType: oracleNumber() },
        { name: 'PCT_FREE', dataType: oracleNumber() },
        { name: 'LOGGING', dataType: oracleVarchar2(3) },
        { name: 'BLEVEL', dataType: oracleNumber() },
        { name: 'LEAF_BLOCKS', dataType: oracleNumber() },
        { name: 'DISTINCT_KEYS', dataType: oracleNumber() },
        { name: 'AVG_LEAF_BLOCKS_PER_KEY', dataType: oracleNumber() },
        { name: 'AVG_DATA_BLOCKS_PER_KEY', dataType: oracleNumber() },
        { name: 'CLUSTERING_FACTOR', dataType: oracleNumber() },
        { name: 'STATUS', dataType: oracleVarchar2(8) },
        { name: 'NUM_ROWS', dataType: oracleNumber() },
        { name: 'SAMPLE_SIZE', dataType: oracleNumber() },
        { name: 'LAST_ANALYZED', dataType: oracleDate() },
        { name: 'DEGREE', dataType: oracleVarchar2(40) },
        { name: 'INSTANCES', dataType: oracleVarchar2(40) },
        { name: 'PARTITIONED', dataType: oracleVarchar2(3) },
        { name: 'TEMPORARY', dataType: oracleVarchar2(1) },
        { name: 'GENERATED', dataType: oracleVarchar2(1) },
        { name: 'SECONDARY', dataType: oracleVarchar2(1) },
        { name: 'BUFFER_POOL', dataType: oracleVarchar2(7) },
        { name: 'FLASH_CACHE', dataType: oracleVarchar2(7) },
        { name: 'CELL_FLASH_CACHE', dataType: oracleVarchar2(7) },
        { name: 'USER_STATS', dataType: oracleVarchar2(3) },
        { name: 'DURATION', dataType: oracleVarchar2(15) },
        { name: 'PCT_DIRECT_ACCESS', dataType: oracleNumber() },
        { name: 'ITYP_OWNER', dataType: oracleVarchar2(128) },
        { name: 'ITYP_NAME', dataType: oracleVarchar2(128) },
        { name: 'PARAMETERS', dataType: oracleVarchar2(1000) },
        { name: 'GLOBAL_STATS', dataType: oracleVarchar2(3) },
        { name: 'DOMIDX_STATUS', dataType: oracleVarchar2(12) },
        { name: 'DOMIDX_OPSTATUS', dataType: oracleVarchar2(6) },
        { name: 'FUNCIDX_STATUS', dataType: oracleVarchar2(8) },
        { name: 'JOIN_INDEX', dataType: oracleVarchar2(3) },
        { name: 'IOT_REDUNDANT_PKEY_ELIM', dataType: oracleVarchar2(3) },
        { name: 'DROPPED', dataType: oracleVarchar2(3) },
        { name: 'VISIBILITY', dataType: oracleVarchar2(9) },
        { name: 'DOMIDX_MANAGEMENT', dataType: oracleVarchar2(14) },
        { name: 'SEGMENT_CREATED', dataType: oracleVarchar2(3) },
        { name: 'ORPHANED_ENTRIES', dataType: oracleVarchar2(3) },
        { name: 'INDEXING', dataType: oracleVarchar2(7) },
        { name: 'AUTO', dataType: oracleVarchar2(3) },
        { name: 'CONSTRAINT_INDEX', dataType: oracleVarchar2(3) },
      ],
      rows
    );
  },
});
