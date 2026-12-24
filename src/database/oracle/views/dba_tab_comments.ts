/**
 * DBA_TAB_COMMENTS — table and view comments.
 */

import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'DBA_TAB_COMMENTS',
  comment: 'Comments on tables and views',
  query({ storage, catalog }) {
    const c = catalog as unknown as { getTableComment?: (s: string, t: string) => string | null };
    const rows: (string | number | null)[][] = [];
    const containers = new Set(catalog.getMaterializedViews().map(mv => `${mv.owner}.${mv.name}`));
    for (const t of storage.getAllTables()) {
      if (containers.has(`${t.schema}.${t.name}`)) continue;
      rows.push([t.schema, t.name, 'TABLE', c.getTableComment?.(t.schema, t.name) ?? null, 1]);
    }
    const recycling = catalog as unknown as { recycledTables(): Array<{ owner: string; name: string; meta: { name: string } }> };
    for (const dropped of recycling.recycledTables()) {
      rows.push([dropped.owner, dropped.name, 'TABLE', c.getTableComment?.(dropped.owner, dropped.meta.name) ?? null, 1]);
    }
    for (const v of storage.getAllViews()) {
      rows.push([v.schema, v.name, 'VIEW', c.getTableComment?.(v.schema, v.name) ?? null, 1]);
    }
    return queryResult(
      [
        col.str('OWNER', 30),
        col.str('TABLE_NAME', 30),
        col.str('TABLE_TYPE', 11),
        col.str('COMMENTS', 4000),
        col.num('ORIGIN_CON_ID'),
      ],
      rows
    );
  },
});
