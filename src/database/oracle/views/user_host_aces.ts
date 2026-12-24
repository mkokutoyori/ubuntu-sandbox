import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { rolesEnabledFor } from '../security/enabledRoles';

registerView({
  name: 'USER_HOST_ACES',
  comment: 'Network access of the current user, by host',
  query({ instance, catalog, currentUser, enabledRoles }) {
    const principals = new Set([currentUser.toUpperCase(), 'PUBLIC', ...rolesEnabledFor(catalog, currentUser, enabledRoles)]);
    return queryResult(
      [col.str('HOST', 1000), col.num('LOWER_PORT'), col.num('UPPER_PORT'), col.str('PRIVILEGE', 128), col.str('STATUS', 7)],
      instance.networkAcls.getHostAces().filter(({ entry }) => principals.has(entry.principal))
        .map(({ host, lowerPort, upperPort, entry }) => [host, lowerPort, upperPort, entry.privilege.toUpperCase(), entry.granted ? 'GRANTED' : 'DENIED']),
    );
  },
});
