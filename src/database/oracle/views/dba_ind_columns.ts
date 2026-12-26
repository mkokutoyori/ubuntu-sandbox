/**
 * DBA_IND_COLUMNS — index column list, from real storage.
 */

import { indexedTableSchemaOf } from '../../engine/storage/BaseStorage';
import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import { ColumnLayout } from '../nested/ColumnLayout';
import { dataLengthOf } from './dba_tab_columns';
import { indexColumnEntries } from '../indexes/IndexColumns';

registerView({
  name: 'DBA_IND_COLUMNS',
  comment: 'Index columns',
  query({ storage, instance }) {
    const layout = new ColumnLayout(instance.types, dataLengthOf);
    const rows: (string | number | null)[][] = [];
    for (const schema of storage.getSchemas()) {
      for (const idx of storage.getIndexes(schema)) {
        const tableOwner = indexedTableSchemaOf(idx, schema);
        const table = storage.getTableMeta(tableOwner, idx.tableName);
        for (const entry of indexColumnEntries(idx, table, storage.getIndexes(tableOwner, idx.tableName), table && layout.of(table).length)) {
          rows.push([schema, idx.name, tableOwner, idx.tableName, entry.columnName, entry.position, entry.length, entry.charLength, entry.descend, null]);
        }
      }
    }
    return queryResult(
      [
        { name: 'INDEX_OWNER', dataType: oracleVarchar2(128) },
        { name: 'INDEX_NAME', dataType: oracleVarchar2(128) },
        { name: 'TABLE_OWNER', dataType: oracleVarchar2(128) },
        { name: 'TABLE_NAME', dataType: oracleVarchar2(128) },
        { name: 'COLUMN_NAME', dataType: oracleVarchar2(4000) },
        { name: 'COLUMN_POSITION', dataType: oracleNumber() },
        { name: 'COLUMN_LENGTH', dataType: oracleNumber() },
        { name: 'CHAR_LENGTH', dataType: oracleNumber() },
        { name: 'DESCEND', dataType: oracleVarchar2(4) },
        { name: 'COLLATED_COLUMN_ID', dataType: oracleNumber() },
      ],
      rows
    );
  },
});
