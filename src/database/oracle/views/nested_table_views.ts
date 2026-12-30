import { col } from './_columns';
import { queryResult, type ColumnMeta } from '../../engine/executor/ResultSet';
import { oracleVarchar2 } from '../../engine/catalog/DataType';
import { userTypeColumns } from '../nested/UserTypeColumns';
import { findUserType } from '../functions/TypeElements';
import { ColumnLayout } from '../nested/ColumnLayout';
import { dataLengthOf, tableColumnRecords } from './dba_tab_columns';
import { nestedColumnRows, TAB_COLS_COLUMNS } from './dba_tab_cols';
import { registerView } from './registry';

const LARGEST_CHARACTER_BYTES = 4;
const padded = (name: string, length: number): ColumnMeta => ({ name, dataType: { ...oracleVarchar2(length), displayWidth: length * LARGEST_CHARACTER_BYTES } });
const DEFAULT_STORAGE = 'DEFAULT'.padStart(30);
const NOT_SUBSTITUTABLE = 'N'.padStart(25);
export const varrayLobName = (objectId: number | undefined, column: number): string => `SYS_LOB${String(objectId ?? 0).padStart(10, '0')}C${String(column).padStart(5, '0')}$$`;
const returned = (locator: boolean | undefined): string => (locator ? 'LOCATOR' : 'VALUE').padStart(20);

registerView({
  name: 'DBA_NESTED_TABLES',
  comment: 'Description of nested tables contained in all tables',
  query({ storage, instance }) {
    return queryResult(
      [
        col.str('OWNER', 128), col.str('TABLE_NAME', 128), col.str('TABLE_TYPE_OWNER', 128), col.str('TABLE_TYPE_NAME', 128), col.str('PARENT_TABLE_NAME', 128),
        col.str('PARENT_TABLE_COLUMN', 4000), padded('STORAGE_SPEC', 30), padded('RETURN_TYPE', 20), padded('ELEMENT_SUBSTITUTABLE', 25),
      ],
      storage.getAllTables().flatMap(table => (table.nestedColumns ?? []).filter(nested => findUserType(instance.types, `${nested.typeOwner}.${nested.typeName}`, table.schema) !== undefined).map(nested => [
        table.schema, nested.storageTable, nested.typeOwner, nested.typeName, table.name, nested.item, DEFAULT_STORAGE, returned(nested.locator), NOT_SUBSTITUTABLE,
      ])),
    );
  },
});

registerView({
  name: 'DBA_NESTED_TABLE_COLS',
  comment: 'Columns of nested tables',
  query({ storage, instance }) {
    return queryResult(TAB_COLS_COLUMNS, nestedColumnRows(tableColumnRecords(storage, new ColumnLayout(instance.types, dataLengthOf), instance.statistics, table => table.nestedIn !== undefined)));
  },
});

registerView({
  name: 'DBA_VARRAYS',
  comment: 'Description of varrays in tables accessible to the user',
  query({ storage, instance, catalog }) {
    const layout = new ColumnLayout(instance.types, dataLengthOf);
    return queryResult(
      [
        col.str('OWNER', 128), col.str('PARENT_TABLE_NAME', 128), col.str('PARENT_TABLE_COLUMN', 4000), col.str('TYPE_OWNER', 128), col.str('TYPE_NAME', 128),
        col.str('LOB_NAME', 128), padded('STORAGE_SPEC', 30), padded('RETURN_TYPE', 20), padded('ELEMENT_SUBSTITUTABLE', 25),
      ],
      storage.getAllTables().flatMap(table => userTypeColumns(instance.types, table.schema, table.columns)
        .filter(item => item.type.collType === 'VARRAY')
        .map(item => [table.schema, table.name, item.item, item.type.owner, item.type.typeName, layout.isLargeVarray(item.type) ? varrayLobName(catalog.objectIdOf(table.schema, table.name), layout.of(table).find(column => column.item === item.item)!.internalId) : null, DEFAULT_STORAGE, returned(false), NOT_SUBSTITUTABLE])),
    );
  },
});
