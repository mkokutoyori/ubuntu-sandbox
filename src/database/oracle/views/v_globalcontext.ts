import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { NON_CDB_CONTAINER_ID } from './realColumnTypes';

registerView({
  name: 'V$GLOBALCONTEXT',
  comment: 'Globally accessed application context attributes',
  query({ instance }) {
    return queryResult(
      [
        col.str('NAMESPACE', 128), col.str('ATTRIBUTE', 128), col.str('VALUE', 4000),
        col.str('USERNAME', 128), col.str('CLIENT_IDENTIFIER', 65), col.num('CON_ID'),
      ],
      instance.globalContexts.entries().map(entry => [
        entry.namespace, entry.attribute, entry.value, entry.username, entry.clientIdentifier, NON_CDB_CONTAINER_ID,
      ]),
    );
  },
});
