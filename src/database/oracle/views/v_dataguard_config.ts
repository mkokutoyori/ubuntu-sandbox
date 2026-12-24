import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'V$DATAGUARD_CONFIG',
  comment: 'Data Guard configuration',
  query({ instance }) {
    const dg = instance.dataGuard;
    const rows: (string | number)[][] = [];
    if (dg.getStandbys().length > 0) {
      rows.push([instance.config.sid, 'NONE', 'PRIMARY DATABASE', instance.getCurrentScn(), 0]);
      for (const s of dg.getStandbys()) {
        rows.push([s.dbUniqueName, instance.config.sid, s.role, 0, 0]);
      }
    }
    return queryResult(
      [
        col.str('DB_UNIQUE_NAME', 30),
        col.str('PARENT_DBUN', 30),
        col.str('DEST_ROLE', 17),
        col.num('CURRENT_SCN'),
        col.num('CON_ID'),
      ],
      rows,
    );
  },
});
