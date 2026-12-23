import { indexedTableSchemaOf } from '../../engine/storage/BaseStorage';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { columnsOf, rowsOf, type ColumnSpec } from './_columns';

const SPEC: readonly ColumnSpec[] = [
  ['OWNER', 'str'], ['INDEX_NAME', 'str'], ['TABLE_NAME', 'str'], ['PARTITIONING_TYPE', 'str', 9], ['SUBPARTITIONING_TYPE', 'str', 9], ['PARTITION_COUNT', 'num'],
  ['DEF_SUBPARTITION_COUNT', 'num'], ['PARTITIONING_KEY_COUNT', 'num'], ['SUBPARTITIONING_KEY_COUNT', 'num'], ['LOCALITY', 'str', 6], ['ALIGNMENT', 'str', 12],
  ['DEF_TABLESPACE_NAME', 'str'], ['DEF_PCT_FREE', 'num'], ['DEF_INI_TRANS', 'num'], ['DEF_MAX_TRANS', 'num'], ['DEF_INITIAL_EXTENT', 'str', 40], ['DEF_NEXT_EXTENT', 'str', 40],
  ['DEF_MIN_EXTENTS', 'str', 40], ['DEF_MAX_EXTENTS', 'str', 40], ['DEF_MAX_SIZE', 'str', 40], ['DEF_PCT_INCREASE', 'str', 40], ['DEF_FREELISTS', 'num'], ['DEF_FREELIST_GROUPS', 'num'],
  ['DEF_LOGGING', 'str', 7], ['DEF_BUFFER_POOL', 'str', 7], ['DEF_FLASH_CACHE', 'str', 7], ['DEF_CELL_FLASH_CACHE', 'str', 7], ['DEF_PARAMETERS', 'str', 1000],
  ['INTERVAL', 'str', 1000], ['AUTOLIST', 'str', 3], ['INTERVAL_SUBPARTITION', 'str', 1000], ['AUTOLIST_SUBPARTITION', 'str', 3],
];

registerView({
  name: 'DBA_PART_INDEXES',
  comment: 'Partitioned indexes',
  query({ storage }) {
    const objects: Record<string, string | number | null>[] = [];
    for (const schema of storage.getSchemas()) {
      for (const index of storage.getIndexes(schema)) {
        if (!index.local) continue;
        const table = storage.getTableMeta(indexedTableSchemaOf(index, schema), index.tableName);
        const partitioning = table?.partitioning;
        if (!table || !partitioning) continue;
        const interval = partitioning.type === 'RANGE' && partitioning.interval ? partitioning.interval.replace(/\s+/g, '').toUpperCase() : null;
        objects.push({
          OWNER: schema, INDEX_NAME: index.name, TABLE_NAME: table.name, PARTITIONING_TYPE: partitioning.type, SUBPARTITIONING_TYPE: 'NONE',
          PARTITION_COUNT: interval ? 1048575 : partitioning.partitions.length, DEF_SUBPARTITION_COUNT: 0, PARTITIONING_KEY_COUNT: partitioning.columns.length,
          SUBPARTITIONING_KEY_COUNT: 0, LOCALITY: 'LOCAL', ALIGNMENT: index.columns[0]?.toUpperCase() === partitioning.columns[0]?.toUpperCase() ? 'PREFIXED' : 'NON_PREFIXED', DEF_TABLESPACE_NAME: table.tablespace ?? 'USERS',
          DEF_INI_TRANS: 2, DEF_MAX_TRANS: 255, DEF_INITIAL_EXTENT: 'DEFAULT', DEF_NEXT_EXTENT: 'DEFAULT', DEF_MIN_EXTENTS: 'DEFAULT', DEF_MAX_EXTENTS: 'DEFAULT',
          DEF_MAX_SIZE: 'DEFAULT', DEF_PCT_INCREASE: 'DEFAULT', DEF_LOGGING: 'NONE', DEF_BUFFER_POOL: 'DEFAULT', DEF_FLASH_CACHE: 'DEFAULT', DEF_CELL_FLASH_CACHE: 'DEFAULT',
          INTERVAL: interval, AUTOLIST: 'NO', AUTOLIST_SUBPARTITION: 'NO',
        });
      }
    }
    return queryResult(columnsOf(SPEC), rowsOf(SPEC, objects));
  },
});
