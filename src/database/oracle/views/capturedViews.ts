import captured from './capturedViews19c.json';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView, findView } from './registry';
import { columnsOf, type ColumnSpec } from './_columns';

interface CapturedView {
  readonly columns: readonly (readonly [string, string, number?])[];
  readonly rows: readonly (readonly (string | number | null)[])[];
}

for (const [name, definition] of Object.entries(captured as unknown as Record<string, CapturedView>)) {
  if (findView(name) !== undefined) continue;
  const spec = definition.columns as unknown as readonly ColumnSpec[];
  registerView({
    name,
    comment: name,
    query() {
      return queryResult(columnsOf(spec), definition.rows.map(row => [...row]));
    },
  });
}
