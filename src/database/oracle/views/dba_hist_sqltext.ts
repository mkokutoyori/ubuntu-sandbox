import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'DBA_HIST_SQLTEXT',
  comment: 'SQL Text',
  query({ instance }) {
    const texts = new Map(instance.awrManager.getSnapshots().flatMap(snapshot => snapshot.sqlStats.map(sql => [sql.sqlId, sql] as const)));
    return queryResult(
      [col.num('DBID'), col.str('SQL_ID', 13), col.clob('SQL_TEXT'), col.num('COMMAND_TYPE'), col.num('CON_DBID'), col.num('CON_ID')],
      [...texts.values()].map(sql => [instance.getDbId(), sql.sqlId, sql.text, sql.commandType, instance.getDbId(), 0]),
    );
  },
});
