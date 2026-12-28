/**
 * PrivilegeEnforcer — centralized DCL/DDL/DML privilege checks for the SQL executor.
 *
 * Owns the Oracle error-code decision rules that were previously duplicated
 * between GRANT, REVOKE and the DML handlers in OracleExecutor:
 *  - ORA-01031 insufficient privileges
 *  - ORA-00942 table or view does not exist (information hiding: preferred
 *    over ORA-01031 when the user holds no privilege at all on the object)
 *  - ORA-01917 user or role does not exist (whole statement refused)
 *  - ORA-01934 circular role grant
 *
 * Reads the shared, mutable ExecutionContext so privilege checks always see
 * the session's current user, and the SecurityEngine through the catalog.
 */

import { isFactoredSchema } from '../naming/FactoredQueries';
import { sysPackageAccess } from '../naming/SysPackages';
import { OracleError } from '../../engine/types/DatabaseError';
import { missingRelation, oracleFailure } from '../OracleFailure';
import { ORACLE_ERRORS } from '../OracleConfig';
import type { ExecutionContext } from '../../engine/executor/BaseExecutor';
import type { OracleCatalog } from '../OracleCatalog';

/** SYSOPER (PUBLIC schema) may only use instance-management privileges. */
const SYSOPER_ALLOWED_PRIVILEGES: ReadonlySet<string> = new Set([
  'ALTER SYSTEM', 'ALTER DATABASE', 'CREATE SESSION',
  'RESTRICTED SESSION',
]);

export const ADMINISTRATIVE_USERS: ReadonlySet<string> = new Set(['SYS', 'PUBLIC', 'SYSBACKUP', 'SYSDG']);

const OBJECT_PRIVILEGE_KINDS = [
  'SELECT', 'INSERT', 'UPDATE', 'DELETE', 'REFERENCES', 'ALTER', 'INDEX',
] as const;

const TABLE_REVEALING_PRIVILEGES = [
  'SELECT ANY TABLE', 'READ ANY TABLE', 'INSERT ANY TABLE', 'UPDATE ANY TABLE', 'DELETE ANY TABLE', 'CREATE ANY TABLE', 'ALTER ANY TABLE',
  'DROP ANY TABLE', 'LOCK ANY TABLE', 'COMMENT ANY TABLE', 'FLASHBACK ANY TABLE', 'UNDER ANY TABLE', 'CREATE ANY INDEX', 'ANALYZE ANY',
  'AUDIT ANY', 'GRANT ANY OBJECT PRIVILEGE',
] as const;

const NO_ROLES: ReadonlySet<string> = new Set();

export type DmlOperation = 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE';

export class PrivilegeEnforcer {
  constructor(
    private readonly catalog: OracleCatalog,
    private readonly context: ExecutionContext,
  ) {}

  private definer: string | null = null;

  private get currentUser(): string { return this.definer ?? this.context.currentUser; }

  actingAs<T>(owner: string, run: () => T): T {
    const previous = this.definer;
    const rolesWereIgnored = this.rolesIgnored;
    this.definer = owner.toUpperCase();
    this.rolesIgnored = false;
    try { return run(); } finally { this.definer = previous; this.rolesIgnored = rolesWereIgnored; }
  }

  private rolesIgnored = false;

  ignoresRoles(): boolean {
    return this.rolesIgnored;
  }

  withoutRoles<T>(run: () => T): T {
    const previous = this.rolesIgnored;
    this.rolesIgnored = true;
    try { return run(); } finally { this.rolesIgnored = previous; }
  }

  private usedPrivileges: string[] = [];

  takeUsedPrivileges(): string[] {
    const used = this.usedPrivileges;
    this.usedPrivileges = [];
    return used;
  }

  private noteUsed(privilege: string): void {
    const upper = privilege.toUpperCase();
    if (!this.usedPrivileges.includes(upper)) this.usedPrivileges.push(upper);
    this.captureSystemUse(upper);
  }

  private captureUse(source: { usedRole: string; path: string[]; adminOption: boolean } | null | undefined, rest: { sysPriv: string | null; objPriv: string | null; objectOwner: string | null; objectName: string | null }): void {
    const capture = this.catalog.privilegeCapture;
    if (!source || !capture.anyEnabled()) return;
    capture.record({
      user: this.currentUser, usedRole: source.usedRole, path: source.path, objectType: rest.objPriv ? 'TABLE' : null,
      adminOption: source.adminOption, osUser: 'oracle', userHost: 'localhost', module: 'sqlplus', ...rest,
    });
  }

  private captureSystemUse(privilege: string): void {
    const engine = this.catalog.getSecurityEngine();
    if (!engine || !this.catalog.privilegeCapture.anyEnabled()) return;
    this.captureUse(engine.privileges.systemPrivilegeSource(this.currentUser, privilege, this.enabledRoles),
      { sysPriv: privilege, objPriv: null, objectOwner: null, objectName: null });
  }

  private captureObjectUse(operation: string, schema: string, name: string): void {
    const engine = this.catalog.getSecurityEngine();
    if (!engine || !this.catalog.privilegeCapture.anyEnabled()) return;
    this.captureUse(engine.privileges.objectPrivilegeSource(this.currentUser, operation, schema, name, this.enabledRoles),
      { sysPriv: null, objPriv: operation, objectOwner: schema, objectName: name });
  }

  /**
   * The roles the session has enabled, or `null` when every granted role
   * counts. Read from the live session so a `SET ROLE` issued mid-session
   * takes effect on the very next statement.
   */
  private get enabledRoles(): ReadonlySet<string> | null {
    if (this.rolesIgnored) return NO_ROLES;
    const session = this.context.session as
      { getEnabledRoles?: () => ReadonlySet<string> | null } | undefined;
    return session?.getEnabledRoles?.() ?? null;
  }

  holdsSystemPrivilege(privilege: string): boolean {
    if (this.currentUser === 'SYS') return true;
    const engine = this.catalog.getSecurityEngine();
    return engine === undefined || engine === null || engine.privileges.hasSystemPrivilege(this.currentUser, privilege, this.enabledRoles);
  }

  mayGrantAnyRole(): boolean {
    return this.holdsSystemPrivilege('GRANT ANY ROLE');
  }

  private noteAdministrativeUse(privilege: string): void {
    const upper = privilege.toUpperCase();
    if (this.definer === null && !this.usedPrivileges.includes(upper)) this.usedPrivileges.push(upper);
  }

  requireAdministrativeConnection(): void {
    if (this.currentUser === 'SYS' || this.currentUser === 'PUBLIC') return;
    throw oracleFailure(ORACLE_ERRORS.ORA_01031);
  }

  requireInstanceOperator(): void {
    if (!ADMINISTRATIVE_USERS.has(this.currentUser)) throw oracleFailure(ORACLE_ERRORS.ORA_01031);
  }

  requireDatabaseAdministrator(): void {
    if (this.currentUser === 'PUBLIC' || !ADMINISTRATIVE_USERS.has(this.currentUser)) throw oracleFailure(ORACLE_ERRORS.ORA_01031);
  }

  seesObject(schema: string, name: string): boolean {
    const engine = this.catalog.getSecurityEngine();
    if (!engine) return true;
    const enabled = this.enabledRoles;
    const kinds = schema.toUpperCase() === 'SYS' && sysPackageAccess(name.toUpperCase()) !== null ? ['EXECUTE'] : [...OBJECT_PRIVILEGE_KINDS, 'EXECUTE', 'READ', 'WRITE'];
    return kinds.some(kind => engine.privileges.hasObjectPrivilege(this.currentUser, kind, schema.toUpperCase(), name.toUpperCase(), enabled));
  }

  mayChangeObject(schema: string, name: string, anyPrivilege: string, objectPrivilege?: string): boolean {
    if (schema.toUpperCase() === this.currentUser) return true;
    if (this.currentUser === 'SYS') { this.noteAdministrativeUse(anyPrivilege); return true; }
    if (this.holdsAnyPrivilege(schema, anyPrivilege)) return true;
    const engine = this.catalog.getSecurityEngine();
    return objectPrivilege !== undefined && engine !== undefined && engine !== null
      && engine.privileges.hasObjectPrivilege(this.currentUser, objectPrivilege, schema.toUpperCase(), name.toUpperCase(), this.enabledRoles);
  }

  /** Throws ORA-01031 if the current user lacks every one of the listed system privileges. */
  requireSystemPrivilege(...privileges: string[]): void {
    const user = this.currentUser;
    if (user === 'SYS') { this.noteAdministrativeUse(privileges[0]); return; }
    if (user === 'PUBLIC') {
      for (const p of privileges) if (SYSOPER_ALLOWED_PRIVILEGES.has(p.toUpperCase())) { this.noteAdministrativeUse(p); return; }
      throw new OracleError(1031, 'insufficient privileges');
    }
    const engine = this.catalog.getSecurityEngine();
    if (!engine) return;
    for (const p of privileges) {
      if (engine.privileges.hasSystemPrivilege(user, p, this.enabledRoles)) { this.noteUsed(p); return; }
    }
    throw new OracleError(1031, 'insufficient privileges');
  }

  /**
   * Throws ORA-01031 if the current user can neither (a) act on their own
   * schema, nor (b) hold an `ANY` system privilege for the operation on the
   * target schema. Used for cross-schema DDL such as `DROP TABLE other.t`.
   */
  requireSchemaOrAnyPrivilege(targetSchema: string, anyPrivilege: string): void {
    const user = this.currentUser;
    if (targetSchema.toUpperCase() === user) return; // own schema
    if (user === 'SYS') { this.noteAdministrativeUse(anyPrivilege); return; }
    const engine = this.catalog.getSecurityEngine();
    if (!engine) return;
    if (!engine.privileges.hasSystemPrivilege(user, anyPrivilege, this.enabledRoles)) {
      throw new OracleError(1031, 'insufficient privileges');
    }
    this.noteUsed(anyPrivilege);
  }

  requireCreatePrivilege(targetSchema: string, ownPrivilege: string, anyPrivilege: string): void {
    if (targetSchema.toUpperCase() === this.currentUser) this.requireSystemPrivilege(ownPrivilege, anyPrivilege);
    else this.requireSystemPrivilege(anyPrivilege);
  }

  canExecuteSysPackage(packageName: string): boolean {
    return this.catalog.canExecuteSysPackage(this.currentUser, packageName, this.enabledRoles);
  }

  requireIndexCreation(indexSchema: string, schema: string, table: string): void {
    if (this.currentUser === 'SYS') { this.noteAdministrativeUse('CREATE ANY INDEX'); return; }
    this.requireTableOperation(schema, table, 'CREATE ANY INDEX', ['INDEX']);
    if (indexSchema !== this.currentUser && !this.holdsAnyPrivilege(indexSchema, 'CREATE ANY INDEX')) throw oracleFailure(ORACLE_ERRORS.ORA_01031);
  }

  requireIndexOperation(indexSchema: string, anyPrivilege: string): void {
    if (this.currentUser === 'SYS') {
      if (indexSchema !== 'SYS') this.noteAdministrativeUse(anyPrivilege);
      return;
    }
    if (indexSchema === this.currentUser || this.holdsAnyPrivilege(indexSchema, anyPrivilege)) return;
    const visible = anyPrivilege === 'DROP ANY INDEX' && this.holdsAnyPrivilege(indexSchema, 'CREATE ANY INDEX');
    throw oracleFailure(visible ? ORACLE_ERRORS.ORA_01031 : ORACLE_ERRORS.ORA_01418);
  }

  private holdsAnyPrivilege(schema: string, anyPrivilege: string): boolean {
    const engine = this.catalog.getSecurityEngine();
    if (engine && !engine.privileges.anyPrivilegeCovers(this.currentUser, anyPrivilege, schema, this.enabledRoles)) return false;
    this.noteUsed(anyPrivilege);
    return true;
  }

  requireTableOperation(targetSchema: string, tableName: string, anyPrivilege: string, objectPrivileges: readonly string[]): void {
    const user = this.currentUser;
    if (user === 'SYS') return;
    const schema = targetSchema.toUpperCase();
    if (schema === user) return;
    const engine = this.catalog.getSecurityEngine();
    if (!engine) return;
    const enabled = this.enabledRoles;
    const table = tableName.toUpperCase();
    if (engine.privileges.anyPrivilegeCovers(user, anyPrivilege, schema, enabled)) { this.noteUsed(anyPrivilege); return; }
    if (objectPrivileges.some(op => engine.privileges.hasObjectPrivilege(user, op, schema, table, enabled))) return;
    const hasAnyObjectPriv = OBJECT_PRIVILEGE_KINDS.some(op => engine.privileges.hasObjectPrivilege(user, op, schema, table, enabled));
    throw hasAnyObjectPriv ? oracleFailure(ORACLE_ERRORS.ORA_01031) : missingRelation();
  }

  /**
   * Throws ORA-00942 when the user cannot see the cross-schema object —
   * Oracle prefers ORA-00942 over ORA-01031 when an object exists but the
   * user has no privilege at all on it (information hiding). When the user
   * holds some other privilege on the object, ORA-01031 is raised instead
   * (the user already knows the object exists).
   */
  requireObjectAccess(targetSchema: string, objectName: string, operation: DmlOperation): void {
    const user = this.currentUser;
    if (user === 'SYS') return;
    const targetUpper = targetSchema.toUpperCase();
    if (targetUpper === user || isFactoredSchema(targetUpper)) return;
    const engine = this.catalog.getSecurityEngine();
    if (!engine) return;
    const enabled = this.enabledRoles;
    const objNameUpper = objectName.toUpperCase();
    if (engine.privileges.objectPrivilegeSource(user, operation, targetUpper, objNameUpper, enabled)) {
      this.captureObjectUse(operation, targetUpper, objNameUpper);
      return;
    }
    if (engine.privileges.anyPrivilegeCovers(user, `${operation} ANY TABLE`, targetUpper, enabled)) { this.noteUsed(`${operation} ANY TABLE`); return; }
    if (engine.privileges.hasObjectPrivilege(user, operation, targetUpper, objNameUpper, enabled)) return;
    const hasAnyObjectPriv = OBJECT_PRIVILEGE_KINDS.some(op =>
      engine.privileges.hasObjectPrivilege(user, op, targetUpper, objNameUpper, enabled));
    if (hasAnyObjectPriv) throw oracleFailure(ORACLE_ERRORS.ORA_01031);
    if (TABLE_REVEALING_PRIVILEGES.some(privilege => engine.privileges.anyPrivilegeCovers(user, privilege, targetUpper, enabled))) throw oracleFailure(ORACLE_ERRORS.ORA_01031);
    throw missingRelation();
  }

  /**
   * The columns the current user may touch for `operation` on the object,
   * or `null` when no column-level restriction applies. Callers use the
   * `null` answer to skip building a column list at all, so the ordinary
   * owner/DBA/table-privilege path stays exactly as cheap as before.
   */
  columnRestriction(
    targetSchema: string, objectName: string, operation: DmlOperation,
  ): ReadonlySet<string> | null {
    const user = this.currentUser;
    if (user === 'SYS') return null;
    const engine = this.catalog.getSecurityEngine();
    if (!engine) return null;
    return engine.privileges.getColumnRestriction(
      user, operation, targetSchema.toUpperCase(), objectName.toUpperCase(), this.enabledRoles);
  }

  /**
   * Throws ORA-01031 when the statement touches a column the current user
   * was not granted. A table-level grant covers every column, a column
   * grant only its own, and the two add up — so the whole check collapses
   * to "is every requested column inside the restriction set".
   *
   * Oracle refuses the statement as a whole: a single ungranted column in
   * an otherwise-permitted list is enough, and nothing is silently pruned.
   */
  requireColumnAccess(
    targetSchema: string, objectName: string, operation: DmlOperation, columns: Iterable<string>,
  ): void {
    const granted = this.columnRestriction(targetSchema, objectName, operation);
    if (granted === null) return;
    for (const col of columns) {
      if (!granted.has(col.toUpperCase())) {
        throw oracleFailure(ORACLE_ERRORS.ORA_01031);
      }
    }
  }

  /**
   * Throws ORA-01917 if any grantee is neither a user nor a role — Oracle
   * refuses the entire GRANT/REVOKE statement before any mutation.
   */
  assertGranteesExist(grantees: string[]): void {
    for (const g of grantees) {
      const gUpper = g.toUpperCase();
      if (gUpper === 'PUBLIC') continue;
      if (!this.catalog.userExists(gUpper) && !this.catalog.roleExists(gUpper)) {
        throw new OracleError(1917, `user or role '${gUpper}' does not exist`);
      }
    }
  }

  /**
   * Throws ORA-01934 when granting `role` to `grantee` would create a cycle —
   * walks the role-grant transitive closure, matching real Oracle.
   */
  assertNoCircularRoleGrant(grantee: string, role: string): void {
    const granteeUpper = grantee.toUpperCase();
    const roleUpper = role.toUpperCase();
    if (granteeUpper === roleUpper) {
      throw new OracleError(1934, 'circular role grant detected');
    }
    const engine = this.catalog.getSecurityEngine();
    if (!engine) return;
    if (engine.privileges.getGrantedRoles(roleUpper).includes(granteeUpper)) {
      throw new OracleError(1934, 'circular role grant detected');
    }
  }

  /**
   * Throws ORA-01031 unless the current user may hand out every listed
   * system privilege or role: SYS, DBA, `GRANT ANY PRIVILEGE`/`GRANT ANY
   * ROLE`, or — the point of this check — holding that very privilege or
   * role `WITH ADMIN OPTION`. Delegation is per privilege: the option on
   * one says nothing about another.
   */
  requireGrantableSystemPrivileges(names: string[]): void {
    const user = this.currentUser;
    const engine = this.catalog.getSecurityEngine();
    const enabled = this.enabledRoles;
    for (const name of names) {
      const upper = name.toUpperCase();
      const isRole = this.catalog.roleExists(upper);
      const blanket = isRole ? 'GRANT ANY ROLE' : 'GRANT ANY PRIVILEGE';
      if (user === 'SYS') {
        if (isRole) this.noteAdministrativeUse(blanket);
        continue;
      }
      if (!engine) return;
      if (engine.privileges.hasSystemPrivilege(user, blanket, enabled)) { this.noteUsed(blanket); continue; }
      if (engine.privileges.isDba(user, enabled)) continue;
      const delegated = isRole
        ? this.catalog.getRoleGrants().some(
          rg => rg.grantee === user && rg.role === upper && rg.adminOption)
        : this.catalog.getSysPrivilegeGrants().some(
          p => p.grantee === user && p.privilege === upper && p.grantable);
      if (!delegated) throw new OracleError(1031, 'insufficient privileges');
    }
  }

  /**
   * Throws ORA-01927 unless the current user may take back the listed
   * object privileges from `grantees`. Oracle lets you revoke only what
   * you granted yourself, short of `GRANT ANY OBJECT PRIVILEGE`.
   */
  requireRevokableObjectPrivileges(
    schema: string, objectName: string, privileges: string[], grantees: string[],
  ): void {
    const user = this.currentUser;
    const sch = schema.toUpperCase();
    if (this.mayGrantAnyPrivilegeOn(sch)) return;

    const obj = objectName.toUpperCase();
    const rows = this.catalog.getTablePrivilegeGrants();
    for (const grantee of grantees) {
      const g = grantee.toUpperCase();
      for (const priv of privileges) {
        const p = priv.toUpperCase();
        const row = rows.find(r =>
          r.grantee === g && r.privilege === p && r.objectSchema === sch && r.objectName === obj);
        if (row && (row.grantor ?? 'SYS') !== user) {
          throw oracleFailure(ORACLE_ERRORS.ORA_01927);
        }
      }
    }
  }

  /**
   * Throws ORA-01031 unless the current user may grant the listed object
   * privileges on `schema.objectName`: owner, SYS, DBA, or holder of every
   * privilege WITH GRANT OPTION.
   */
  requireGrantableObjectPrivileges(schema: string, objectName: string, privileges: string[]): void {
    if (this.mayGrantAnyPrivilegeOn(schema)) return;
    if (!privileges.every(privilege => this.mayPassOn(schema, objectName, privilege))) throw oracleFailure(ORACLE_ERRORS.ORA_01031);
  }

  requireGrantableDirectoryPrivileges(directory: string, privileges: string[]): void {
    if (this.mayGrantAnyDirectoryPrivilege() || privileges.every(privilege => this.mayPassOn('SYS', directory, privilege))) return;
    throw oracleFailure(this.seesObject('SYS', directory) ? ORACLE_ERRORS.ORA_01031 : ORACLE_ERRORS.ORA_22930);
  }

  requireVisibleForGrant(schema: string, objectName: string): void {
    if (!this.mayGrantAnyPrivilegeOn(schema) && !this.seesObject(schema, objectName)) throw missingRelation();
  }

  grantableAmong(schema: string, objectName: string, privileges: string[]): string[] {
    return this.mayGrantAnyPrivilegeOn(schema) ? privileges : privileges.filter(privilege => this.mayPassOn(schema, objectName, privilege));
  }

  private mayPassOn(schema: string, objectName: string, privilege: string): boolean {
    return this.catalog.getTablePrivilegeGrants().some(grant => grant.grantee === this.currentUser && grant.privilege === privilege.toUpperCase()
      && grant.objectSchema === schema && grant.objectName === objectName && grant.grantable === true);
  }

  private mayGrantAnyPrivilegeOn(schema: string): boolean {
    if (schema === this.currentUser) return true;
    if (this.currentUser === 'SYS') { this.noteAdministrativeUse('GRANT ANY OBJECT PRIVILEGE'); return true; }
    if (!this.holdsAnyPrivilege(schema, 'GRANT ANY OBJECT PRIVILEGE')) return false;
    this.noteUsed('GRANT ANY OBJECT PRIVILEGE');
    return true;
  }

  mayGrantAnyDirectoryPrivilege(): boolean {
    if (this.currentUser === 'SYS') return true;
    const engine = this.catalog.getSecurityEngine();
    if (engine && !engine.privileges.hasSystemPrivilege(this.currentUser, 'GRANT ANY OBJECT PRIVILEGE', this.enabledRoles)) return false;
    this.noteUsed('GRANT ANY OBJECT PRIVILEGE');
    return true;
  }
}
