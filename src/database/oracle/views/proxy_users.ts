import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { authorizationConstraint, type ProxyGrant } from '../security/ProxyAuthorization';

const authentication = (grant: ProxyGrant): string => (grant.authenticationRequired ? 'YES' : 'NO');

registerView({
  name: 'PROXY_USERS',
  comment: 'Proxy authentication grants',
  query({ catalog }) {
    return queryResult(
      [col.str('PROXY', 128), col.str('CLIENT', 128), col.str('AUTHENTICATION', 3), col.str('FLAGS', 35)],
      catalog.getProxyUsers().map(grant => [grant.proxy, grant.client, authentication(grant), authorizationConstraint(grant)]),
    );
  },
});

registerView({
  name: 'DBA_PROXIES',
  comment: 'Proxy authentication grants',
  query({ catalog }) {
    return queryResult(
      [
        col.str('PROXY', 128), col.str('CLIENT', 128), col.str('AUTHENTICATION', 3), col.str('AUTHORIZATION_CONSTRAINT', 35),
        col.str('ROLE', 128), col.str('PROXY_AUTHORITY', 9),
      ],
      catalog.getProxyUsers().flatMap(grant => (grant.roles.length === 0 ? [null] : grant.roles)
        .map(role => [grant.proxy, grant.client, authentication(grant), authorizationConstraint(grant), role, 'DATABASE'])),
    );
  },
});
