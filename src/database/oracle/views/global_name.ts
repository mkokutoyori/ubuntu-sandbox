import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'GLOBAL_NAME',
  comment: 'global database name',
  query({ instance, sessionSid }) {
    const session = instance.getLiveSessions().find(live => live.sid === sessionSid);
    const container = session === undefined ? undefined : instance.multitenant.findByConId(session.containerId);
    return queryResult([col.str('GLOBAL_NAME', 4000)], [[container?.name ?? instance.config.sid]]);
  },
});
