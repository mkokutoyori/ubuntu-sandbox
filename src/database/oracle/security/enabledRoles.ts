import type { BaseCatalog } from '../../engine/catalog/BaseCatalog';

export function rolesEnabledFor(catalog: BaseCatalog, user: string, chosen: ReadonlySet<string> | null | undefined): ReadonlySet<string> {
  const grants = catalog.getRoleGrants();
  const roleNames = new Set(catalog.getAllRoles().map(role => role.name.toUpperCase()));
  const holder = user.toUpperCase();
  const enabled = new Set<string>();
  const queue: string[] = [holder];
  while (queue.length > 0) {
    const grantee = queue.shift()!;
    for (const grant of grants) {
      const role = grant.role.toUpperCase();
      if (grant.grantee.toUpperCase() !== grantee || !roleNames.has(role) || enabled.has(role)) continue;
      if (grantee === holder && chosen && !chosen.has(role)) continue;
      enabled.add(role);
      queue.push(role);
    }
  }
  return enabled;
}
