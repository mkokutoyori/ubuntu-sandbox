import { indexOwnerOf } from '../../engine/storage/BaseStorage';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { columnsOf, rowsOf, type ColumnSpec } from './_columns';

const SPEC: readonly ColumnSpec[] = [
  ['OWNER', 'str'], ['NAME', 'str'], ['OBJECT_TYPE', 'str', 5], ['COLUMN_NAME', 'str'], ['COLUMN_POSITION', 'num'], ['COLLATED_COLUMN_ID', 'num'],
];

registerView({
  name: 'DBA_PART_KEY_COLUMNS',
  comment: 'Partition key columns',
  query({ storage }) {
    const objects: Record<string, string | number | null>[] = [];
    for (const table of storage.getAllTables()) {
      table.partitioning?.columns.forEach((column, position) => {
        objects.push({ OWNER: table.schema, NAME: table.name, OBJECT_TYPE: 'TABLE', COLUMN_NAME: column, COLUMN_POSITION: position + 1 });
      });
      for (const index of storage.getIndexes(table.schema, table.name)) {
        if (!index.local) continue;
        table.partitioning?.columns.forEach((column, position) => {
          objects.push({ OWNER: indexOwnerOf(index, table.schema), NAME: index.name, OBJECT_TYPE: 'INDEX', COLUMN_NAME: column, COLUMN_POSITION: position + 1 });
        });
      }
    }
    return queryResult(columnsOf(SPEC), rowsOf(SPEC, objects));
  },
});
