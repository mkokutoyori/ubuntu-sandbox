/**
 * PrivilegeChecker — Verify system and object privileges for a given user.
 *
 * Works with BaseCatalog's privilege collections to answer:
 *   - Does user X have system privilege P?
 *   - Does user X have object privilege P on schema.object?
 *   - Does role R expand to include privilege P?
 *
 * This is intentionally read-only: it only checks, never grants.
 *
 * Two questions live here and must not be confused (see
 * `docs/PRD-Oracle-Access-Management.md` §7.1):
 *   - « quels rôles cet utilisateur détient-il » — `getGrantedRoles()`,
 *     what the administration views report, unaffected by `SET ROLE`;
 *   - « quels rôles comptent maintenant » — `getEffectiveRoles()`, what
 *     authorization consults, narrowed by the session's enabled set.
 * Every privilege check below asks the second one.
 */

import type { BaseCatalog, CatalogPrivilege } from '../../engine/catalog/BaseCatalog';

/** The roles a session has enabled; `null` means "all granted ones". */
export type EnabledRoles = ReadonlySet<string> | null;

interface RoleSnapshot {
  rolesByGrantee: Map<string, string[]> | null;
  systemGrants: Set<string> | null;
  grantedRoles: Map<string, readonly string[]>;
  effectiveRoles: Map<string, readonly string[]>;
}

export class PrivilegeChecker {
  private snapshot: RoleSnapshot | null = null;

  constructor(private readonly catalog: BaseCatalog) {}

  withRoleSnapshot<T>(run: () => T): T {
    if (this.snapshot !== null) return run();
    this.snapshot = { rolesByGrantee: null, systemGrants: null, grantedRoles: new Map(), effectiveRoles: new Map() };
    try {
      return run();
    } finally {
      this.snapshot = null;
    }
  }

  private rolesHeldBy(grantee: string): readonly string[] {
    const snapshot = this.snapshot;
    if (snapshot === null) return this.catalog.getRoleGrants().filter((grant) => grant.grantee === grantee).map((grant) => grant.role);
    snapshot.rolesByGrantee ??= this.rolesByGrantee();
    return snapshot.rolesByGrantee.get(grantee) ?? [];
  }

  private rolesByGrantee(): Map<string, string[]> {
    const byGrantee = new Map<string, string[]>();
    for (const grant of this.catalog.getRoleGrants()) {
      const held = byGrantee.get(grant.grantee);
      if (held === undefined) byGrantee.set(grant.grantee, [grant.role]);
      else held.push(grant.role);
    }
    return byGrantee;
  }

  private roleClosure(seeds: readonly string[], visited: Set<string>): string[] {
    const queue = [...seeds];
    const outsideSnapshot = this.snapshot === null ? this.rolesByGrantee() : null;
    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const role of outsideSnapshot === null ? this.rolesHeldBy(current) : outsideSnapshot.get(current) ?? []) {
        if (!visited.has(role)) {
          visited.add(role);
          queue.push(role);
        }
      }
    }
    return Array.from(visited);
  }

  private remembered(cache: Map<string, readonly string[]> | undefined, key: string, compute: () => string[]): string[] {
    if (cache === undefined) return compute();
    const known = cache.get(key);
    if (known !== undefined) return [...known];
    const computed = compute();
    cache.set(key, computed);
    return [...computed];
  }

  // ── System privilege checks ───────────────────────────────────────

  hasSystemPrivilege(username: string, privilege: string, enabled: EnabledRoles = null): boolean {
    const upper = username.toUpperCase();
    const priv = privilege.toUpperCase();
    return this.hasSystemPrivilegeDirect(upper, priv)
      || this.hasSystemPrivilegeViaRoles(upper, priv, enabled);
  }

  private hasSystemPrivilegeDirect(upper: string, priv: string): boolean {
    const snapshot = this.snapshot;
    if (snapshot === null) {
      return this.catalog.getSysPrivilegeGrants().some(
        (p: CatalogPrivilege) => p.grantee === upper && p.privilege === priv
      );
    }
    snapshot.systemGrants ??= new Set(this.catalog.getSysPrivilegeGrants().map((p: CatalogPrivilege) => `${p.grantee}\u0000${p.privilege}`));
    return snapshot.systemGrants.has(`${upper}\u0000${priv}`);
  }

  private hasSystemPrivilegeViaRoles(upper: string, priv: string, enabled: EnabledRoles): boolean {
    const roles = this.getEffectiveRoles(upper, enabled);
    for (const role of roles) {
      if (this.hasSystemPrivilegeDirect(role, priv)) return true;
    }
    return false;
  }

  /**
   * Roles that carry privileges right now: the granted set, narrowed to
   * what the session has enabled. Enabling a role enables the roles it
   * itself holds, so the narrowing is applied at the top of the walk and
   * the closure is taken from there.
   */
  getEffectiveRoles(username: string, enabled: EnabledRoles): string[] {
    if (enabled === null) return this.getGrantedRoles(username);
    const key = `${username.toUpperCase()}\u0000${[...enabled].sort().join('\u0000')}`;
    return this.remembered(this.snapshot?.effectiveRoles, key, () => {
      const seeds = this.getGrantedRoles(username).filter(r => enabled.has(r));
      return this.roleClosure(seeds, new Set<string>(seeds));
    });
  }

  /** Return all roles granted to a user (recursively, breadth-first). */
  getGrantedRoles(username: string): string[] {
    const upper = username.toUpperCase();
    return this.remembered(this.snapshot?.grantedRoles, upper, () => this.roleClosure([upper], new Set<string>()));
  }

  private pathToHolder(username: string, enabled: EnabledRoles, holds: (holder: string) => { adminOption: boolean } | null): { usedRole: string; path: string[]; adminOption: boolean } | null {
    const upper = username.toUpperCase();
    const direct = holds(upper);
    if (direct) return { usedRole: upper, path: [upper], adminOption: direct.adminOption };
    const allowed = new Set(this.getEffectiveRoles(upper, enabled));
    const queue: string[][] = [[upper]];
    const seen = new Set<string>([upper]);
    while (queue.length > 0) {
      const path = queue.shift()!;
      const current = path[path.length - 1];
      for (const role of this.rolesHeldBy(current)) {
        if (seen.has(role) || !allowed.has(role)) continue;
        seen.add(role);
        const next = [...path, role];
        const found = holds(role);
        if (found) return { usedRole: role, path: next, adminOption: found.adminOption };
        queue.push(next);
      }
    }
    const viaPublic = holds('PUBLIC');
    return viaPublic ? { usedRole: 'PUBLIC', path: ['PUBLIC'], adminOption: viaPublic.adminOption } : null;
  }

  systemPrivilegeSource(username: string, privilege: string, enabled: EnabledRoles = null): { usedRole: string; path: string[]; adminOption: boolean } | null {
    const priv = privilege.toUpperCase();
    return this.pathToHolder(username, enabled, holder => {
      const grant = this.catalog.getSysPrivilegeGrants().find(p => p.grantee === holder && p.privilege === priv);
      return grant ? { adminOption: grant.grantable } : null;
    });
  }

  objectPrivilegeSource(username: string, privilege: string, objectSchema: string, objectName: string, enabled: EnabledRoles = null): { usedRole: string; path: string[]; adminOption: boolean } | null {
    const priv = privilege.toUpperCase();
    const schema = objectSchema.toUpperCase();
    const obj = objectName.toUpperCase();
    return this.pathToHolder(username, enabled, holder => {
      const grant = this.catalog.getTablePrivilegeGrants().find(p => p.grantee === holder && p.privilege === priv && p.objectSchema === schema && p.objectName === obj);
      return grant ? { adminOption: grant.grantable } : null;
    });
  }

  anyPrivilegeCovers(username: string, anyPrivilege: string, objectSchema: string, enabled: EnabledRoles = null): boolean {
    if (objectSchema.toUpperCase() !== 'SYS') return this.hasSystemPrivilege(username, anyPrivilege, enabled);
    return anyPrivilege.toUpperCase() === 'SELECT ANY TABLE' && this.hasSystemPrivilege(username, 'SELECT ANY DICTIONARY', enabled);
  }

  // ── Object privilege checks ───────────────────────────────────────

  hasObjectPrivilege(
    username: string,
    privilege: string,
    objectSchema: string,
    objectName: string,
    enabled: EnabledRoles = null,
  ): boolean {
    const upper = username.toUpperCase();
    const priv = privilege.toUpperCase();
    const schema = objectSchema.toUpperCase();
    const obj = objectName.toUpperCase();

    // Owner always has full access on own objects
    if (upper === schema) return true;

    // DBA role = all privileges
    if (this.hasSystemPrivilege(upper, 'DBA', enabled)) return true;

    // ANY privilege
    const anyPriv = `${priv} ANY TABLE`;
    if (this.anyPrivilegeCovers(upper, anyPriv, schema, enabled)) return true;

    const schemaPriv = priv === 'EXECUTE' ? 'EXECUTE ANY PROCEDURE' : anyPriv;
    const holders = new Set<string>([upper, ...this.getEffectiveRoles(upper, enabled), 'PUBLIC']);
    if (this.catalog.getSchemaPrivileges().some(p => holders.has(p.grantee) && p.schema === schema && p.privilege === schemaPriv)) return true;

    // Direct grant OR object privilege inherited through any granted
    // role. DBA scripts routinely `GRANT SELECT ON x TO role` and rely
    // on the user picking it up transitively.
    const grantees = new Set<string>([upper, ...this.getEffectiveRoles(upper, enabled), 'PUBLIC']);
    const cat = this.catalog as unknown as {
      tabPrivileges: CatalogPrivilege[];
      colPrivileges?: Array<{ grantee: string; privilege: string; objectSchema: string; objectName: string; columnName: string }>;
    };
    const tableMatch = cat.tabPrivileges.some(
      (p) =>
        grantees.has(p.grantee) &&
        p.privilege === priv &&
        p.objectSchema === schema &&
        p.objectName === obj
    );
    if (tableMatch) return true;
    // Column-level grants count too. They are restrictive (the executor
    // is responsible for refusing access to ungranted columns), but for
    // existence-vs-privilege disambiguation the user is considered to
    // have *some* access on the object.
    const colPrivs = cat.colPrivileges ?? [];
    return colPrivs.some(
      (p) =>
        grantees.has(p.grantee) &&
        p.privilege === priv &&
        p.objectSchema === schema &&
        p.objectName === obj
    );
  }

  /**
   * The columns `username` may touch for `privilege` on the object, or
   * `null` when nothing restricts them — ownership, DBA, `<priv> ANY
   * TABLE`, or a table-level grant, which in Oracle always covers every
   * column. A returned set is exhaustive: a column absent from it is not
   * granted, and a table-level grant added later widens back to `null`
   * rather than intersecting.
   *
   * Holding no column grant at all is `null` too, not an empty set: that
   * is not a restriction but a plain absence of privilege, and answering
   * it is the object-level check's job — it alone knows whether to hide
   * the object behind ORA-00942 or admit it with ORA-01031.
   */
  getColumnRestriction(
    username: string,
    privilege: string,
    objectSchema: string,
    objectName: string,
    enabled: EnabledRoles = null,
  ): ReadonlySet<string> | null {
    const upper = username.toUpperCase();
    const priv = privilege.toUpperCase();
    const schema = objectSchema.toUpperCase();
    const obj = objectName.toUpperCase();

    if (upper === schema) return null;
    if (this.hasSystemPrivilege(upper, 'DBA', enabled)) return null;
    if (this.anyPrivilegeCovers(upper, `${priv} ANY TABLE`, schema, enabled)) return null;

    const grantees = new Set<string>([upper, ...this.getEffectiveRoles(upper, enabled), 'PUBLIC']);
    const cat = this.catalog as unknown as {
      tabPrivileges: CatalogPrivilege[];
      colPrivileges?: Array<{ grantee: string; privilege: string; objectSchema: string; objectName: string; columnName: string }>;
    };
    const tableMatch = cat.tabPrivileges.some(
      (p) =>
        grantees.has(p.grantee) &&
        p.privilege === priv &&
        p.objectSchema === schema &&
        p.objectName === obj
    );
    if (tableMatch) return null;

    const granted = new Set<string>();
    for (const p of cat.colPrivileges ?? []) {
      if (grantees.has(p.grantee) && p.privilege === priv
        && p.objectSchema === schema && p.objectName === obj) {
        granted.add(p.columnName.toUpperCase());
      }
    }
    return granted.size > 0 ? granted : null;
  }

  // ── DBA check ────────────────────────────────────────────────────

  isDba(username: string, enabled: EnabledRoles = null): boolean {
    return this.hasSystemPrivilege(username, 'DBA', enabled)
      || this.getEffectiveRoles(username, enabled).includes('DBA');
  }

  canGrantAny(username: string): boolean {
    return this.hasSystemPrivilege(username, 'GRANT ANY PRIVILEGE')
      || this.isDba(username);
  }

  canCreateUser(username: string): boolean {
    return this.hasSystemPrivilege(username, 'CREATE USER')
      || this.isDba(username);
  }

  canAlterUser(username: string): boolean {
    return this.hasSystemPrivilege(username, 'ALTER USER')
      || this.isDba(username);
  }

  canDropUser(username: string): boolean {
    return this.hasSystemPrivilege(username, 'DROP USER')
      || this.isDba(username);
  }

  canAlterSystem(username: string): boolean {
    return this.hasSystemPrivilege(username, 'ALTER SYSTEM')
      || this.isDba(username);
  }

  canSelectAnyTable(username: string): boolean {
    return this.hasSystemPrivilege(username, 'SELECT ANY TABLE')
      || this.isDba(username);
  }
}
