import { queryResult } from '../../engine/executor/ResultSet';
import { col } from './_columns';
import { registerView } from './registry';

registerView({
  name: 'DBA_UNUSED_COL_TABS',
  comment: 'All tables with unused columns in the database',
  query({ storage }) {
    return queryResult(
      [col.str('OWNER', 128), col.str('TABLE_NAME', 128), col.num('COUNT')],
      storage.getAllTables().filter(t => (t.unusedColumns ?? 0) > 0).map(t => [t.schema, t.name, t.unusedColumns ?? 0]),
    );
  },
});
