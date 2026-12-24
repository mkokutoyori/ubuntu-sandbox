/**
 * DBA_TAB_MODIFICATIONS — DML counted per table since the last DBMS_STATS gather, as recorded
 * by the statistics manager from the executor; a table with no change since has no row.
 */

import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'DBA_TAB_MODIFICATIONS',
  comment: 'DML modifications since last stats',
  query({ storage, instance }) {
    const rows: (string | number | null)[][] = [];
    const modifications = instance.statistics?.getModifications();
    for (const t of storage.getAllTables()) {
      const m = modifications?.get(`${t.schema}.${t.name}`);
      if (!m) continue;
      rows.push([t.schema, t.name, null, null, m.inserts, m.updates, m.deletes, m.timestamp.toISOString(), 'NO', 0]);
    }
    return queryResult(
      [
        col.str('TABLE_OWNER', 128),
        col.str('TABLE_NAME', 128),
        col.str('PARTITION_NAME', 128),
        col.str('SUBPARTITION_NAME', 128),
        col.num('INSERTS'),
        col.num('UPDATES'),
        col.num('DELETES'),
        col.date('TIMESTAMP'),
        col.str('TRUNCATED', 3),
        col.num('DROP_SEGMENTS'),
      ],
      rows,
    );
  },
});
