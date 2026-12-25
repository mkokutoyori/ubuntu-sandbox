import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import type { ViewContext } from './types';
import { NON_CDB_CONTAINER_ID } from './realColumnTypes';

const attributesSetBy = ({ instance, sessionSid }: ViewContext) =>
  instance.getLiveSessions().find(live => live.sid === sessionSid)?.listContextEntries() ?? [];

registerView({
  name: 'V$CONTEXT',
  comment: 'Application context attributes set in the current session',
  query(context) {
    return queryResult(
      [col.str('NAMESPACE', 128), col.str('ATTRIBUTE', 128), col.str('VALUE', 4000), col.num('CON_ID')],
      attributesSetBy(context).map(entry => [entry.namespace, entry.attribute, entry.value, NON_CDB_CONTAINER_ID]),
    );
  },
});

registerView({
  name: 'SESSION_CONTEXT',
  text: 'select namespace, attribute, value from v_$context',
  query(context) {
    return queryResult(
      [col.str('NAMESPACE', 128), col.str('ATTRIBUTE', 128), col.str('VALUE', 4000)],
      attributesSetBy(context).map(({ namespace, attribute, value }) => [namespace, attribute, value]),
    );
  },
});
