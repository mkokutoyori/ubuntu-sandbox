import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { NON_CDB_CONTAINER_ID } from './realColumnTypes';

registerView({
  name: 'DBA_CONTEXT',
  comment: 'Registered application contexts',
  query({ catalog }) {
    return queryResult(
      [
        col.str('NAMESPACE', 128),
        col.str('SCHEMA', 128),
        col.str('PACKAGE', 128),
        col.str('TYPE', 22),
        col.num('ORIGIN_CON_ID'),
        col.str('TRACKING', 3),
      ],
      catalog.applicationContexts.all()
        .sort((a, b) => a.namespace.localeCompare(b.namespace))
        .map(context => [context.namespace, context.schema, context.package, context.type, NON_CDB_CONTAINER_ID, 'YES']),
    );
  },
});
