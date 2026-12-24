import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { columnsOf, rowsOf, type ColumnSpec } from './_columns';

const SPEC: readonly ColumnSpec[] = [
  ['OWNER', 'str'], ['NAME', 'str'], ['OBJECT_TYPE', 'str', 5], ['COLUMN_NAME', 'str'], ['COLUMN_POSITION', 'num'], ['COLLATED_COLUMN_ID', 'num'],
];

registerView({
  name: 'DBA_SUBPART_KEY_COLUMNS',
  comment: 'Subpartition key columns',
  query({ storage }) {
    const objects: Record<string, string | number | null>[] = [];
    for (const table of storage.getAllTables()) {
      table.partitioning?.subpartitioning?.columns.forEach((column, position) => {
        objects.push({ OWNER: table.schema, NAME: table.name, OBJECT_TYPE: 'TABLE', COLUMN_NAME: column, COLUMN_POSITION: position + 1 });
      });
    }
    return queryResult(columnsOf(SPEC), rowsOf(SPEC, objects));
  },
});
