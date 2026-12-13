/**
 * DBA_COL_COMMENTS — column comments.
 */

import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'DBA_COL_COMMENTS',
  comment: 'Comments on columns',
  query({ storage, catalog }) {
    const cat = catalog as unknown as { getColumnComment?: (s: string, t: string, c: string) => string | null };
    const rows: (string | number | null)[][] = [];
    for (const t of storage.getAllTables()) {
      for (const c of t.columns) {
        rows.push([t.schema, t.name, c.name, cat.getColumnComment?.(t.schema, t.name, c.name) ?? null, 1]);
      }
    }
    for (const view of storage.getAllViews()) {
      for (const columnName of view.columns ?? []) rows.push([view.schema, view.name, columnName, cat.getColumnComment?.(view.schema, view.name, columnName) ?? null, 1]);
    }
    const recycling = catalog as unknown as { recycledTables(): Array<{ owner: string; name: string; meta: { name: string; columns: Array<{ name: string }> } }> };
    for (const dropped of recycling.recycledTables()) {
      for (const c of dropped.meta.columns) rows.push([dropped.owner, dropped.name, c.name, cat.getColumnComment?.(dropped.owner, dropped.meta.name, c.name) ?? null, 1]);
    }
    return queryResult(
      [
        col.str('OWNER', 30),
        col.str('TABLE_NAME', 30),
        col.str('COLUMN_NAME', 30),
        col.str('COMMENTS', 4000),
        col.num('ORIGIN_CON_ID'),
      ],
      rows
    );
  },
});
