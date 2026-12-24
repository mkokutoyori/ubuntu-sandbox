import captured from './capturedViews19c.json';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView, findView } from './registry';
import { col } from './_columns';
import { oracleNumber } from '../../engine/catalog/DataType';

interface CapturedView {
  readonly columns: readonly (readonly [string, string, number?])[];
  readonly rows: readonly (readonly (string | number | null)[])[];
}

for (const [name, definition] of Object.entries(captured as unknown as Record<string, CapturedView>)) {
  if (findView(name) !== undefined) continue;
  const columns = definition.columns.map(([columnName, kind, width]) => (kind === 'str' ? col.str(columnName, width ?? 128) : kind === 'num' ? { name: columnName, dataType: oracleNumber(width) } : kind === 'long' ? col.long(columnName) : col.date(columnName)));
  registerView({
    name,
    comment: name,
    query() {
      return queryResult(columns, definition.rows.map(row => [...row]));
    },
  });
}
