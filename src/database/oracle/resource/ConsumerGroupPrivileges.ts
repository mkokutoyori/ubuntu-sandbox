import type { OracleCatalog } from '../OracleCatalog';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import { OTHER_GROUPS, ResourceManagerRefusal, type ResourceManager } from './ResourceManager';

export const RESOURCE_MANAGER_PRIVILEGE = 'ADMINISTER RESOURCE MANAGER';

export function requireSwitchTarget(manager: ResourceManager, group: string): void {
  manager.requireSwitchableGroup(group);
  if (group === OTHER_GROUPS) throw new ResourceManagerRefusal('other-groups-target', [oracleError(ORACLE_ERRORS.ORA_29396, group)]);
}

function granteesReaching(catalog: OracleCatalog, username: string): Set<string> {
  const reached = new Set([username, 'PUBLIC']);
  for (const grantee of reached) {
    for (const grant of catalog.getRoleGrants()) if (grant.grantee === grantee) reached.add(grant.role);
  }
  return reached;
}

export function mayBeSwitchedTo(manager: ResourceManager, catalog: OracleCatalog, username: string, group: string): boolean {
  if (username === 'SYS') return true;
  const grantees = granteesReaching(catalog, username);
  return manager.switchGrantsHeld().some(grant => grant.group === group && grantees.has(grant.grantee));
}
