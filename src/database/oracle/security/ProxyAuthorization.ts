export type ProxyRoleMode = 'ALL' | 'ONLY' | 'EXCEPT' | 'NONE';

export interface ProxyGrant {
  client: string;
  proxy: string;
  roleMode: ProxyRoleMode;
  roles: string[];
  authenticationRequired: boolean;
}

const CONSTRAINT: Readonly<Record<ProxyRoleMode, string>> = {
  ALL: 'PROXY MAY ACTIVATE ALL CLIENT ROLES',
  ONLY: 'PROXY MAY ACTIVATE ROLE',
  EXCEPT: 'PROXY MAY NOT ACTIVATE ROLE',
  NONE: 'NO CLIENT ROLES MAY BE ACTIVATED',
};

interface SingleRoleProxyGrant extends Omit<ProxyGrant, 'roleMode' | 'roles'> { role: string | null; noRoles: boolean }

export function proxyGrantOf(stored: ProxyGrant | SingleRoleProxyGrant): ProxyGrant {
  if ('roleMode' in stored) return stored;
  const { client, proxy, authenticationRequired, role, noRoles } = stored;
  const narrowed: ProxyRoleMode = role === null ? 'ALL' : 'ONLY';
  return { client, proxy, authenticationRequired, roleMode: noRoles ? 'NONE' : narrowed, roles: role === null ? [] : [role] };
}

export const authorizationConstraint = (grant: ProxyGrant): string => CONSTRAINT[grant.roleMode];

export function proxyMayActivate(grant: ProxyGrant, role: string): boolean {
  const named = grant.roles.includes(role.toUpperCase());
  switch (grant.roleMode) {
    case 'ALL': return true;
    case 'ONLY': return named;
    case 'EXCEPT': return !named;
    case 'NONE': return false;
  }
}
