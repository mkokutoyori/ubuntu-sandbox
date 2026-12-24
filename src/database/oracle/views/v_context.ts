import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { NON_CDB_CONTAINER_ID } from './realColumnTypes';

registerView({
  name: 'V$CONTEXT',
  comment: 'Application context attributes set in the current session',
  query({ instance, sessionSid }) {
    const session = instance.getLiveSessions().find(live => live.sid === sessionSid);
    return queryResult(
      [col.str('NAMESPACE', 128), col.str('ATTRIBUTE', 128), col.str('VALUE', 4000), col.num('CON_ID')],
      (session?.listContextEntries() ?? []).map(entry => [entry.namespace, entry.attribute, entry.value, NON_CDB_CONTAINER_ID]),
    );
  },
});
