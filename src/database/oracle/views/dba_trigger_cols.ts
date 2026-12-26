import { queryResult } from '../../engine/executor/ResultSet';
import { col } from './_columns';
import { columnNamesOf } from '../storage/ConstraintHolders';
import { registerView } from './registry';

registerView({
  name: 'DBA_TRIGGER_COLS',
  comment: 'Column usage in triggers',
  query({ storage }) {
    return queryResult(
      [col.str('TRIGGER_OWNER', 128), col.str('TRIGGER_NAME', 128), col.str('TABLE_OWNER', 128), col.str('TABLE_NAME', 128), col.str('COLUMN_NAME', 4000), col.str('COLUMN_LIST', 3), col.str('COLUMN_USAGE', 17)],
      storage.getAllTriggers().flatMap(t => {
        const columns = columnNamesOf(storage, t.tableSchema, t.tableName);
        return (t.columnUsage ?? []).filter(({ column }) => columns.includes(column))
          .map(({ column, listed, usage }) => [t.schema, t.name, t.tableSchema, t.tableName, column, listed ? 'YES' : 'NO', usage]);
      }),
    );
  },
});
