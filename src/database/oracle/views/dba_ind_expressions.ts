/**
 * DBA_IND_EXPRESSIONS — the expression behind every function-based or descending index column.
 */

import { indexedTableSchemaOf } from '../../engine/storage/BaseStorage';
import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import { col } from './_columns';
import { ColumnLayout } from '../nested/ColumnLayout';
import { dataLengthOf } from './dba_tab_columns';
import { indexColumnEntries } from '../indexes/IndexColumns';

registerView({
  name: 'DBA_IND_EXPRESSIONS',
  comment: 'Index expressions',
  query({ storage, instance }) {
    const layout = new ColumnLayout(instance.types, dataLengthOf);
    const rows: (string | number | null)[][] = [];
    for (const schema of storage.getSchemas()) {
      for (const idx of storage.getIndexes(schema)) {
        const tableOwner = indexedTableSchemaOf(idx, schema);
        const table = storage.getTableMeta(tableOwner, idx.tableName);
        for (const entry of indexColumnEntries(idx, table, storage.getIndexes(tableOwner, idx.tableName), table && layout.of(table).length)) {
          if (entry.expression !== null) rows.push([schema, idx.name, tableOwner, idx.tableName, entry.expression, entry.position]);
        }
      }
    }
    return queryResult(
      [
        { name: 'INDEX_OWNER', dataType: oracleVarchar2(128) },
        { name: 'INDEX_NAME', dataType: oracleVarchar2(128) },
        { name: 'TABLE_OWNER', dataType: oracleVarchar2(128) },
        { name: 'TABLE_NAME', dataType: oracleVarchar2(128) },
        col.long('COLUMN_EXPRESSION'),
        { name: 'COLUMN_POSITION', dataType: oracleNumber() },
      ],
      rows
    );
  },
});
