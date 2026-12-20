import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'ALL_CONTEXT',
  comment: 'Description of all active context namespaces under the current session',
  query({ instance, catalog, sessionSid }) {
    const session = instance.getLiveSessions().find(live => live.sid === sessionSid);
    const activeNamespaces = new Set((session?.listContextEntries() ?? []).map(entry => entry.namespace));
    return queryResult(
      [col.str('NAMESPACE', 128), col.str('SCHEMA', 128), col.str('PACKAGE', 128)],
      [...activeNamespaces]
        .map(namespace => catalog.applicationContexts.find(namespace))
        .filter(context => context !== undefined)
        .map(context => [context.namespace, context.schema, context.package]),
    );
  },
});
