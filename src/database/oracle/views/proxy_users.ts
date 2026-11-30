import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import type { ProxyGrant } from '../OracleCatalog';

function authorizationConstraint(grant: ProxyGrant): string {
  if (grant.noRoles) return 'NO CLIENT ROLES MAY BE ACTIVATED';
  return grant.role ? 'PROXY MAY ACTIVATE ROLE' : 'PROXY MAY ACTIVATE ALL CLIENT ROLES';
}

function baseColumns() {
  return [
    col.str('PROXY', 128),
    col.str('CLIENT', 128),
    col.str('AUTHENTICATION', 3),
    col.str('AUTHORIZATION_CONSTRAINT', 35),
    col.str('ROLE', 128),
  ];
}

function baseRow(grant: ProxyGrant): (string | null)[] {
  return [grant.proxy, grant.client, grant.authenticationRequired ? 'YES' : 'NO', authorizationConstraint(grant), grant.role];
}

registerView({
  name: 'PROXY_USERS',
  comment: 'Proxy authentication grants',
  query({ catalog }) {
    return queryResult(baseColumns(), catalog.getProxyUsers().map(baseRow));
  },
});

registerView({
  name: 'DBA_PROXIES',
  comment: 'Proxy authentication grants',
  query({ catalog }) {
    return queryResult([...baseColumns(), col.str('PROXY_AUTHORITY', 9)], catalog.getProxyUsers().map(g => [...baseRow(g), 'DATABASE']));
  },
});
