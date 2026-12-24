/**
 * SecurityDclExecutor — DCL/security statement handlers.
 *
 * Extracted from the OracleExecutor god class (backlog O7). Owns:
 * GRANT / REVOKE (system privileges, roles, object and column grants),
 * AUDIT / NOAUDIT (traditional auditing), unified audit policies, TDE
 * key management (ADMINISTER KEY MANAGEMENT) and COMMENT ON.
 *
 * Enforces the real Oracle error ladder for this family:
 * ORA-00942/00904 (missing object/column), ORA-01749 (self grant),
 * ORA-01917 (bad grantee), ORA-01924/01927 (revoke without grant),
 * ORA-01931 (grant to SYS), ORA-46365 (missing audit policy),
 * ORA-46651 (keystore location required).
 */

import { followSynonyms } from '../naming/SynonymResolution';
import type { ExecutionContext } from '../../engine/executor/BaseExecutor';
import { type ResultSet, emptyResult } from '../../engine/executor/ResultSet';
import type {
  GrantStatement, RevokeStatement, AuditStatement, NoauditStatement,
  CreateAuditPolicyStatement, AlterAuditPolicyStatement, AuditContextStatement, AuditPolicyClauses,
  DropAuditPolicyStatement, AuditPolicyStatement,
  AdministerKeyManagementStatement, CommentStatement,
} from '../../engine/parser/ASTNode';
import { OracleError } from '../../engine/types/DatabaseError';
import { findView } from '../views/registry';
import { SYS_PACKAGE_NAMES } from '../naming/SysPackages';
import { builtinPackageRegistry } from '../packages/PackageRegistry';
import type { OracleStorage } from '../OracleStorage';
import type { OracleCatalog } from '../OracleCatalog';
import type { PrivilegeEnforcer } from '../security/PrivilegeEnforcer';
import { ORACLE_SYSTEM_PRIVILEGES, isAdministrativePrivilege } from '../security/systemPrivileges';
import { ORACLE_ERRORS, oracleError, oracleErrorCode } from '../OracleConfig';
import { missingRelation, oracleFailure } from '../OracleFailure';
import type { OracleInstance } from '../OracleInstance';
import { ALL_OBJECT_PRIVILEGES, OBJECT_PRIVILEGE_NAMES, isAllObjectPrivileges, objectPrivilegeRefusal, type GrantableObjectKind } from '../security/objectPrivilegeKinds';
import { UnifiedPolicyStore, type PolicyAlteration } from '../security/audit/unified/UnifiedPolicyStore';
import type { EnablementKind } from '../security/audit/unified/UnifiedAuditPolicy';
import { auditOptionFault, objectActionsFor, expandAuditOptions } from '../security/audit/classic/AuditOptionCatalog';
import type { ObjectAuditMode, StatementAuditOption } from '../security/audit/classic/ClassicAuditPolicy';

const SPACE_PRIVILEGE = 'UNLIMITED TABLESPACE';
const ALL_AUDIT_OPTIONS: ReadonlySet<string> = new Set(['ALL', 'ALL STATEMENTS', 'ALL PRIVILEGES']);

export interface SecurityDclDeps {
  storage: OracleStorage;
  catalog: OracleCatalog;
  context: ExecutionContext;
  privileges: PrivilegeEnforcer;
  instance: OracleInstance;
  identifyGrantees(accounts: readonly { username: string; password: string }[]): void;
}

const SCHEMA_PRIVILEGES: ReadonlySet<string> = new Set([
  'SELECT ANY TABLE',
  'INSERT ANY TABLE',
  'UPDATE ANY TABLE',
  'DELETE ANY TABLE',
  'EXECUTE ANY PROCEDURE',
  'CREATE ANY TABLE',
  'ALTER ANY TABLE',
  'DROP ANY TABLE',
  'CREATE ANY INDEX',
  'ALTER ANY INDEX',
  'DROP ANY INDEX',
  'CREATE ANY VIEW',
  'DROP ANY VIEW',
  'CREATE ANY PROCEDURE',
  'ALTER ANY PROCEDURE',
  'DROP ANY PROCEDURE',
  'CREATE ANY SEQUENCE',
  'SELECT ANY SEQUENCE',
  'ALTER ANY SEQUENCE',
  'DROP ANY SEQUENCE',
  'CREATE ANY SYNONYM',
  'DROP ANY SYNONYM',
  'CREATE ANY TRIGGER',
  'ALTER ANY TRIGGER',
  'DROP ANY TRIGGER',
  'CREATE ANY TYPE',
  'ALTER ANY TYPE',
  'DROP ANY TYPE',
  'EXECUTE ANY TYPE',
  'UNDER ANY TYPE',
  'UNDER ANY VIEW',
  'LOCK ANY TABLE',
  'COMMENT ANY TABLE',
  'FLASHBACK ANY TABLE',
  'CREATE ANY MATERIALIZED VIEW',
  'DROP ANY MATERIALIZED VIEW',
  'ALTER ANY MATERIALIZED VIEW',
  'DEBUG ANY PROCEDURE',
  'READ ANY TABLE',
]);

export class SecurityDclExecutor {
  constructor(private readonly deps: SecurityDclDeps) {}

  private get catalog(): OracleCatalog { return this.deps.catalog; }
  private get storage(): OracleStorage { return this.deps.storage; }
  private get privileges(): PrivilegeEnforcer { return this.deps.privileges; }
  private get context(): ExecutionContext { return this.deps.context; }

  private resolveSchema(explicit?: string | null): string {
    return (explicit || this.context.currentSchema).toUpperCase();
  }

  // ── GRANT / REVOKE ────────────────────────────────────────────────

  private granteesOf(stmt: GrantStatement | RevokeStatement): string[] {
    const grantees = stmt.grantees && stmt.grantees.length > 0 ? stmt.grantees : [stmt.grantee];
    if (new Set(grantees.map(name => name.toUpperCase())).size !== grantees.length) throw this.failure(ORACLE_ERRORS.ORA_01700);
    return grantees;
  }

  /**
   * Expand the ALL PRIVILEGES shortcut into the full set of system
   * privileges, matching real Oracle's DBA_SYS_PRIVS expansion. Entries
   * keep whether they came from the shortcut (REVOKE must not raise
   * ORA-01927 for individual misses of an ALL expansion).
   */
  private expandSystemPrivileges(privileges: string[]): { name: string; fromAll: boolean }[] {
    const expanded: { name: string; fromAll: boolean }[] = [];
    for (const priv of privileges) {
      if (priv.toUpperCase() === 'ALL PRIVILEGES') {
        // GRANT ALL PRIVILEGES never includes the administrative
        // (password-file) privileges — they are granted explicitly only.
        for (const p of ORACLE_SYSTEM_PRIVILEGES) {
          if (!isAdministrativePrivilege(p)) expanded.push({ name: p, fromAll: true });
        }
      } else {
        expanded.push({ name: priv, fromAll: false });
      }
    }
    return expanded;
  }

  /**
   * Validate the object of a GRANT exists — granting on a missing table /
   * schema must raise ORA-00942 (Oracle never silently succeeds).
   */
  private grantableObjectExists(schema: string, objName: string): boolean {
    const tableExists = this.storage.getTableMeta(schema, objName) != null;
    const viewExists = this.storage.getViewMeta?.(schema, objName) != null;
    const sequenceExists = this.storage.getSequence?.(schema, objName) != null;
    if (tableExists || viewExists || sequenceExists || this.catalog.isSysBaseTable(schema, objName)) return true;
    if (schema === 'SYS' && findView(objName) !== undefined) return true;
    if (schema === 'SYS' && (SYS_PACKAGE_NAMES.has(objName) || builtinPackageRegistry.list().some(r => r.fullName.toUpperCase().startsWith(`${objName}.`)))) return true;
    if (this.catalog.getStoredUnits().some(u => u.schema === schema && u.name === objName)) return true;
    return this.isUserType(schema, objName);
  }

  private isUserType(schema: string, objName: string): boolean {
    const types = this.deps.instance.types;
    return types.getObjectTypes().some(t => t.owner === schema && t.typeName === objName)
      || types.getCollectionTypes().some(t => t.owner === schema && t.typeName === objName);
  }

  private objectKind(schema: string, objName: string): GrantableObjectKind | null {
    if (this.storage.getTableMeta(schema, objName) != null || this.catalog.isSysBaseTable(schema, objName)) return 'TABLE';
    if (this.storage.getViewMeta?.(schema, objName) != null) return 'VIEW';
    if (this.storage.getSequence?.(schema, objName) != null) return 'SEQUENCE';
    if (schema === 'SYS' && findView(objName) !== undefined) return 'VIEW';
    if (schema === 'SYS' && (SYS_PACKAGE_NAMES.has(objName) || builtinPackageRegistry.list().some(r => r.fullName.toUpperCase().startsWith(`${objName}.`)))) return 'PACKAGE';
    const unit = this.catalog.getStoredUnits().find(u => u.schema === schema && u.name === objName);
    if (unit === undefined) return this.isUserType(schema, objName) ? 'TYPE' : null;
    return unit.type === 'PROCEDURE' || unit.type === 'FUNCTION' ? unit.type : 'PACKAGE';
  }

  private expandObjectPrivileges(kind: GrantableObjectKind | null, privileges: readonly string[]): string[] {
    const expanded: string[] = [];
    for (const privilege of privileges) {
      const upper = privilege.toUpperCase();
      if (isAllObjectPrivileges(upper)) expanded.push(...(kind === null ? [] : ALL_OBJECT_PRIVILEGES[kind]));
      else expanded.push(privilege);
    }
    return expanded;
  }

  private assertPrivilegesFitKind(kind: GrantableObjectKind | null, privileges: readonly string[]): void {
    for (const privilege of privileges) if (!OBJECT_PRIVILEGE_NAMES.has(privilege.toUpperCase())) throw this.failure(ORACLE_ERRORS.ORA_00990);
    if (kind === null) return;
    for (const privilege of privileges) {
      const refusal = objectPrivilegeRefusal(kind, privilege);
      if (refusal !== null) throw this.failure(ORACLE_ERRORS[refusal]);
    }
  }

  private assertNoColumnListOnSelect(stmt: GrantStatement | RevokeStatement): void {
    for (const privilege of Object.keys(stmt.privilegeColumns ?? {})) {
      if (['SELECT', 'DELETE', 'ALL', 'ALL PRIVILEGES'].includes(privilege.toUpperCase())) throw this.failure(ORACLE_ERRORS.ORA_00969);
    }
  }

  private assertGrantableObjectExists(schema: string, objName: string): void {
    if (!this.grantableObjectExists(schema, objName)) {
      throw missingRelation();
    }
  }

  private codeTarget(stmt: GrantStatement | RevokeStatement): { owner: string; name: string; kind: 'PACKAGE' | 'FUNCTION' | 'PROCEDURE' } {
    const target = stmt.codeGrantee!;
    const owner = (target.schema ?? this.context.currentSchema ?? this.context.currentUser).toUpperCase();
    if (!this.catalog.findStoredUnit(owner, target.name, target.kind)) throw this.failure(ORACLE_ERRORS.ORA_04042);
    return { owner, name: target.name.toUpperCase(), kind: target.kind };
  }

  private failure(template: string, ...values: string[]): OracleError {
    return oracleFailure(template, ...values);
  }

  private grantRolesToCode(stmt: GrantStatement): ResultSet {
    const roles = stmt.privileges.map(p => p.toUpperCase());
    for (const role of roles) if (!this.catalog.roleExists(role)) throw new OracleError(1919, oracleError(ORACLE_ERRORS.ORA_01919, role).replace(/^ORA-\d+: /, ''));
    const target = this.codeTarget(stmt);
    for (const role of roles) {
      if (!this.catalog.getRoleGrants().some(g => g.grantee === target.owner && g.role === role)) throw this.failure(ORACLE_ERRORS.ORA_01924, role);
    }
    for (const role of roles) this.catalog.grantRoleToCode(target.owner, target.name, target.kind, role);
    return emptyResult('Grant succeeded.');
  }

  private revokeRolesFromCode(stmt: RevokeStatement): ResultSet {
    const target = this.codeTarget(stmt);
    for (const role of stmt.privileges.map(p => p.toUpperCase())) {
      if (!this.catalog.revokeRoleFromCode(target.owner, target.name, target.kind, role)) throw this.failure(ORACLE_ERRORS.ORA_01924, role);
    }
    return emptyResult('Revoke succeeded.');
  }

  private schemaPrivilegesOf(stmt: GrantStatement | RevokeStatement): string[] {
    const names = stmt.privileges.map(p => p.toUpperCase());
    for (const name of names) if (!SCHEMA_PRIVILEGES.has(name)) throw this.failure(ORACLE_ERRORS.ORA_00990);
    return names;
  }

  private grantOnSchema(stmt: GrantStatement): ResultSet {
    const schema = stmt.onSchema!.toUpperCase();
    if (!this.catalog.userExists(schema)) throw this.failure(ORACLE_ERRORS.ORA_25705, schema);
    const grantees = this.granteesOf(stmt);
    this.privileges.assertGranteesExist(grantees);
    const names = this.schemaPrivilegesOf(stmt);
    for (const grantee of grantees) for (const name of names) this.catalog.grantSchemaPrivilege(grantee, name, schema, !!stmt.withAdminOption);
    return emptyResult('Grant succeeded.');
  }

  private revokeOnSchema(stmt: RevokeStatement): ResultSet {
    const schema = stmt.onSchema!.toUpperCase();
    if (!this.catalog.userExists(schema)) throw this.failure(ORACLE_ERRORS.ORA_25705, schema);
    const grantees = this.granteesOf(stmt);
    this.privileges.assertGranteesExist(grantees);
    const names = this.schemaPrivilegesOf(stmt);
    for (const grantee of grantees) {
      for (const name of names) {
        if (!this.catalog.revokeSchemaPrivilege(grantee, name, schema)) throw this.failure(ORACLE_ERRORS.ORA_25709, grantee.toUpperCase());
      }
    }
    return emptyResult('Revoke succeeded.');
  }

  executeGrant(stmt: GrantStatement): ResultSet {
    const catalog = this.catalog;
    this.assertNoColumnListOnSelect(stmt);
    if (stmt.onSchema) return this.grantOnSchema(stmt);
    if (stmt.codeGrantee) return this.grantRolesToCode(stmt);
    const grantees = this.granteesOf(stmt);
    // Oracle refuses the entire statement with ORA-01917 if any name is wrong.
    if (!stmt.objectName && stmt.objectType !== 'DIRECTORY') this.assertKnownPrivilegeNames(this.expandSystemPrivileges(stmt.privileges).map(e => e.name));
    if (stmt.passwords !== undefined) this.deps.identifyGrantees(stmt.passwords.map((password, index) => ({ username: grantees[index].toUpperCase(), password })));
    this.privileges.assertGranteesExist(grantees);
    if (stmt.objectType === 'DIRECTORY') {
      const dirName = stmt.objectName!.toUpperCase();
      if (!this.catalog.getDirectory(dirName)) {
        throw oracleFailure(ORACLE_ERRORS.ORA_04043, dirName);
      }
      this.privileges.requireGrantableObjectPrivileges('SYS', dirName, stmt.privileges);
      for (const grantee of grantees) {
        for (const priv of stmt.privileges) {
          this.catalog.grantTablePrivilege(grantee, priv, 'SYS', dirName, stmt.withGrantOption, this.context.currentUser);
        }
      }
      return emptyResult('Grant succeeded.');
    }
    // Granting system privs / roles requires GRANT ANY PRIVILEGE or DBA.
    // Granting an object priv requires owning the object or having WITH GRANT OPTION.
    if (stmt.objectName) {
      const user = this.context.currentUser;
      const { schema, name: objName } = followSynonyms(
        this.storage,
        { schema: this.resolveSchema(stmt.objectSchema), name: stmt.objectName.toUpperCase() },
        { exists: (target) => this.grantableObjectExists(target.schema, target.name), publicFallback: !stmt.objectSchema },
      );
      if (stmt.withAdminOption) throw this.failure(ORACLE_ERRORS.ORA_00993);
      this.privileges.requireGrantableObjectPrivileges(schema, objName, stmt.privileges);
      this.assertGrantableObjectExists(schema, objName);
      const kind = this.objectKind(schema, objName);
      this.assertPrivilegesFitKind(kind, stmt.privileges.filter(privilege => !isAllObjectPrivileges(privilege)));
      const privileges = this.expandObjectPrivileges(kind, stmt.privileges);
      if (stmt.withGrantOption && grantees.some(g => catalog.roleExists(g))) {
        throw new OracleError(1926, oracleError(ORACLE_ERRORS.ORA_01926).replace(/^ORA-\d+: /, ''));
      }
      // Self-grant (owner grants to themselves) — ORA-01749.
      for (const grantee of grantees) {
        if (grantee.toUpperCase() === schema || grantee.toUpperCase() === user.toUpperCase()) {
          throw new OracleError(1749, 'you may not GRANT/REVOKE privileges to/from yourself');
        }
      }
      this.assertGrantedColumnsExist(schema, objName, privileges.flatMap(priv => stmt.privilegeColumns?.[priv.toUpperCase()] ?? []));
      for (const grantee of grantees) {
        for (const priv of privileges) {
          const cols = stmt.privilegeColumns?.[priv.toUpperCase()];
          if (cols && cols.length > 0) {
            // Column-level grant: only DBA_COL_PRIVS, not DBA_TAB_PRIVS.
            for (const c of cols) {
              catalog.grantColumnPrivilege(grantee, priv, schema, objName, c, this.grantorFor(schema, objName, priv, user), stmt.withGrantOption);
            }
          } else {
            catalog.grantTablePrivilege(grantee, priv, schema, objName, stmt.withGrantOption, this.grantorFor(schema, objName, priv, user));
          }
        }
      }
    } else {
      const expanded = this.expandSystemPrivileges(stmt.privileges);
      this.assertKnownPrivilegeNames(expanded.map(e => e.name));
      if (stmt.withGrantOption) {
        throw new OracleError(1939, 'invalid option specified for WITH clause in the GRANT statement');
      }
      this.privileges.requireGrantableSystemPrivileges(expanded.map(e => e.name));
      for (const grantee of grantees) {
        for (const { name: priv, fromAll } of expanded) {
          if (fromAll && priv === SPACE_PRIVILEGE && catalog.roleExists(grantee)) continue;
          if (catalog.roleExists(priv)) {
            if (catalog.roleExists(grantee) && catalog.getAllRoles().some(r => r.name === priv.toUpperCase() && r.authenticationType !== 'NONE')) {
              throw new OracleError(28405, 'cannot grant secure role to a role');
            }
            this.privileges.assertNoCircularRoleGrant(grantee, priv);
            catalog.grantRole(grantee, priv, stmt.withAdminOption);
            if (priv.toUpperCase() === 'DBA' && !catalog.roleExists(grantee)) catalog.grantSystemPrivilege(grantee, SPACE_PRIVILEGE);
          } else {
            if (priv.toUpperCase() === SPACE_PRIVILEGE && catalog.roleExists(grantee)) throw oracleFailure(ORACLE_ERRORS.ORA_01931, SPACE_PRIVILEGE);
            // Self-grant of SYSDBA/SYSOPER/etc on SYS — ORA-01931.
            if (grantee.toUpperCase() === 'SYS') {
              throw new OracleError(1931, 'role/privilege cannot be granted to SYS');
            }
            if (isAdministrativePrivilege(priv)) {
              // Administrative privileges land in the password file
              // (V$PWFILE_USERS), not DBA_SYS_PRIVS.
              catalog.grantAdminPrivilege(grantee, priv);
            } else {
              catalog.grantSystemPrivilege(grantee, priv, stmt.withAdminOption);
            }
          }
        }
      }
    }
    return emptyResult('Grant succeeded.');
  }

  private assertGrantedColumnsExist(schema: string, objectName: string, columns: readonly string[]): void {
    const known = this.storage.getTableMeta(schema, objectName)?.columns.map(column => column.name)
      ?? this.storage.getViewMeta?.(schema, objectName)?.columns ?? [];
    const unknown = columns.find(column => !known.some(name => name.toUpperCase() === column.toUpperCase()));
    if (unknown !== undefined) throw this.failure(ORACLE_ERRORS.ORA_00904, unknown.toUpperCase());
  }

  private assertKnownPrivilegeNames(names: string[]): void {
    for (const name of names) {
      const upper = name.toUpperCase();
      if (!this.catalog.roleExists(upper) && !ORACLE_SYSTEM_PRIVILEGES.has(upper) && !isAdministrativePrivilege(upper)) {
        if (/\s/.test(upper)) throw new OracleError(990, 'missing or invalid privilege');
        throw this.failure(this.privileges.mayGrantAnyRole() ? ORACLE_ERRORS.ORA_01919 : ORACLE_ERRORS.ORA_01924, upper);
      }
    }
  }

  private grantorFor(schema: string, objectName: string, privilege: string, user: string): string {
    const who = user.toUpperCase();
    if (who === schema.toUpperCase()) return who;
    const holdsWithGrantOption = this.catalog.getTablePrivilegeGrants().some(r => r.grantee === who
      && r.privilege === privilege.toUpperCase() && r.objectSchema === schema.toUpperCase() && r.objectName === objectName.toUpperCase() && r.grantable);
    return holdsWithGrantOption ? who : schema.toUpperCase();
  }

  private assertObjectPrivilegesGranted(
    schema: string, objectName: string, privileges: string[],
    privilegeColumns: Record<string, string[]> | undefined, grantees: string[],
  ): void {
    const sch = schema.toUpperCase();
    const obj = objectName.toUpperCase();
    const tableGrants = this.catalog.getTablePrivilegeGrants();
    const columnGrants = this.catalog.getColumnPrivileges();
    for (const grantee of grantees) {
      const g = grantee.toUpperCase();
      for (const priv of privileges) {
        const p = priv.toUpperCase();
        const columns = privilegeColumns?.[p];
        const held = columns && columns.length > 0
          ? columns.every(c => columnGrants.some(r => r.grantee === g && r.privilege === p && r.objectSchema === sch && r.objectName === obj && r.columnName.toUpperCase() === c.toUpperCase()))
          : tableGrants.some(r => r.grantee === g && r.privilege === p && r.objectSchema === sch && r.objectName === obj)
            || columnGrants.some(r => r.grantee === g && r.privilege === p && r.objectSchema === sch && r.objectName === obj);
        if (!held) throw oracleFailure(ORACLE_ERRORS.ORA_01927);
      }
    }
  }

  executeRevoke(stmt: RevokeStatement): ResultSet {
    const catalog = this.catalog;
    this.assertNoColumnListOnSelect(stmt);
    if (stmt.codeGrantee) return this.revokeRolesFromCode(stmt);
    if (stmt.onSchema) return this.revokeOnSchema(stmt);
    const grantees = this.granteesOf(stmt);
    if (!stmt.objectName && stmt.objectType !== 'DIRECTORY') this.assertKnownPrivilegeNames(this.expandSystemPrivileges(stmt.privileges).map(e => e.name));
    this.privileges.assertGranteesExist(grantees);
    if (stmt.objectType === 'DIRECTORY') {
      const dirName = stmt.objectName!.toUpperCase();
      for (const grantee of grantees) {
        for (const priv of stmt.privileges) {
          catalog.revokeTablePrivilege(grantee, priv, 'SYS', dirName);
        }
      }
      return emptyResult('Revoke succeeded.');
    }
    // REVOKE {ADMIN|GRANT} OPTION FOR — only strip the option flag,
    // keep the underlying privilege row.
    if (stmt.strippingOption) {
      for (const grantee of grantees) {
        for (const priv of stmt.privileges) {
          if (stmt.objectName) {
            const schema = this.resolveSchema(stmt.objectSchema);
            catalog.stripTableGrantOption(grantee, priv, schema, stmt.objectName);
          } else if (catalog.roleExists(priv)) {
            catalog.stripRoleAdminOption(grantee, priv);
          } else {
            catalog.stripSystemGrantOption(grantee, priv);
          }
        }
      }
      return emptyResult('Revoke succeeded.');
    }
    if (stmt.objectName) {
      const schema = (stmt.objectSchema || this.context.currentSchema).toUpperCase();
      const objectName = stmt.objectName.toUpperCase();
      this.assertGrantableObjectExists(schema, objectName);
      const kind = this.objectKind(schema, objectName);
      const everything = stmt.privileges.some(isAllObjectPrivileges);
      const explicit = stmt.privileges.filter(privilege => !isAllObjectPrivileges(privilege));
      this.assertPrivilegesFitKind(kind, explicit);
      this.privileges.requireRevokableObjectPrivileges(
        schema, objectName, everything ? this.expandObjectPrivileges(kind, stmt.privileges) : explicit, grantees);
      for (const priv of stmt.privileges) {
        const named = stmt.privilegeColumns?.[priv.toUpperCase()];
        if (named && named.length > 0) {
          const message = oracleError(ORACLE_ERRORS.ORA_01750);
          throw new OracleError(oracleErrorCode(message), message);
        }
      }
      this.assertObjectPrivilegesGranted(schema, objectName, explicit, stmt.privilegeColumns, grantees);
      const revoked = everything ? this.expandObjectPrivileges(kind, stmt.privileges) : explicit;
      for (const grantee of grantees) {
        for (const priv of revoked) {
          const cols = stmt.privilegeColumns?.[priv.toUpperCase()];
          if (cols && cols.length > 0) {
            for (const c of cols) catalog.revokeColumnPrivilege(grantee, priv, schema, objectName, c);
          } else {
            catalog.revokeTablePrivilege(grantee, priv, schema, objectName);
            for (const held of catalog.getColumnPrivileges().filter(r => r.grantee === grantee.toUpperCase() && r.privilege === priv.toUpperCase() && r.objectSchema === schema && r.objectName === objectName)) {
              catalog.revokeColumnPrivilege(grantee, priv, schema, objectName, held.columnName);
            }
          }
        }
      }
      catalog.invalidateDependentUnitsOwnedBy(schema, objectName, grantees);
    } else {
      const expanded = this.expandSystemPrivileges(stmt.privileges);
      this.assertKnownPrivilegeNames(expanded.map(e => e.name));
      this.privileges.requireGrantableSystemPrivileges(expanded.map(e => e.name));
      for (const grantee of grantees) {
        for (const entry of expanded) {
          const granteeU = grantee.toUpperCase();
          const privU = entry.name.toUpperCase();
          if (catalog.roleExists(entry.name)) {
            const hadRole = catalog.getRoleGrants().some(r => r.grantee === granteeU && r.role === privU);
            if (!hadRole && !entry.fromAll) {
              throw oracleFailure(ORACLE_ERRORS.ORA_01951, privU, granteeU);
            }
            catalog.revokeRole(grantee, entry.name);
            if (privU === 'DBA' && !catalog.roleExists(granteeU)) this.withdrawSpace(granteeU);
          } else if (isAdministrativePrivilege(entry.name)) {
            if (!catalog.mayRevokeAdminPrivilege(granteeU, privU) && !entry.fromAll) {
              throw oracleFailure(ORACLE_ERRORS.ORA_01927);
            }
            catalog.revokeAdminPrivilege(grantee, entry.name);
          } else {
            const hadPriv = catalog.getSysPrivilegeGrants().some(p => p.grantee === granteeU && p.privilege === privU)
              || catalog.getTablePrivilegeGrants().some(p => p.grantee === granteeU && p.privilege === privU);
            if (!hadPriv && !entry.fromAll) throw this.failure(ORACLE_ERRORS.ORA_01952, granteeU);
            if (privU === SPACE_PRIVILEGE) this.withdrawSpace(granteeU);
            else catalog.revokeSystemPrivilege(grantee, entry.name);
          }
        }
      }
    }
    return emptyResult('Revoke succeeded.');
  }

  private withdrawSpace(grantee: string): void {
    this.catalog.revokeSystemPrivilege(grantee, SPACE_PRIVILEGE);
    this.catalog.getSecurityEngine()?.quotas.withdrawAll(grantee);
  }

  // ── AUDIT / NOAUDIT (traditional auditing) ────────────────────────

  private sessionAuditOptions: StatementAuditOption[] = [];

  sessionScopedAuditOptions(): readonly StatementAuditOption[] { return this.sessionAuditOptions; }

  private auditFailure(template: string, ...values: readonly (string | number)[]): OracleError {
    const message = oracleError(template, ...values);
    return new OracleError(oracleErrorCode(message), message);
  }

  private auditUsers(stmt: AuditStatement | NoauditStatement): (string | null)[] {
    const users = stmt.byUsers ?? (stmt.byUser ? [stmt.byUser] : []);
    for (const user of users) {
      if (!this.catalog.userExists(user.toUpperCase())) throw this.auditFailure(ORACLE_ERRORS.ORA_01435).about(user);
    }
    return users.length > 0 ? users.map(u => u.toUpperCase()) : [null];
  }

  private validateStatementAuditOptions(options: readonly string[]): void {
    for (const option of options) {
      if (ALL_AUDIT_OPTIONS.has(option)) continue;
      const fault = auditOptionFault(option.split(' '));
      if (fault === null) continue;
      throw this.auditFailure(fault.kind === 'invalid' ? ORACLE_ERRORS.ORA_00956 : fault.kind === 'missingOn' ? ORACLE_ERRORS.ORA_00969 : ORACLE_ERRORS.ORA_00933);
    }
  }

  private resolveAuditedObject(stmt: AuditStatement | NoauditStatement): { schema: string; name: string; type: string } | null {
    if (stmt.onSpecial?.kind === 'DIRECTORY') {
      const name = (stmt.onSpecial.name ?? '').toUpperCase();
      if (!this.catalog.getDirectory(name)) throw this.auditFailure(ORACLE_ERRORS.ORA_04043, name);
      return { schema: 'SYS', name, type: 'DIRECTORY' };
    }
    if (!stmt.onObject) return null;
    const schema = (stmt.onObject.schema ?? this.context.currentUser).toUpperCase();
    const name = stmt.onObject.name.toUpperCase();
    const found = this.catalog.enumerateObjects().find(o => o.owner.toUpperCase() === schema && o.name.toUpperCase() === name);
    if (!found) throw this.auditFailure(ORACLE_ERRORS.ORA_00942);
    return { schema, name, type: found.type };
  }

  private requireAuditAuthority(stmt: AuditStatement | NoauditStatement, target: { schema: string; type: string } | null): void {
    if (stmt.onSpecial?.kind === 'DEFAULT') {
      this.privileges.requireSystemPrivilege('AUDIT SYSTEM');
      return;
    }
    if (target === null) {
      if (!(stmt as AuditStatement).inSessionCurrent) this.privileges.requireSystemPrivilege('AUDIT SYSTEM');
      return;
    }
    const owns = target.type !== 'DIRECTORY' && target.schema === this.context.currentUser.toUpperCase();
    if (!owns) this.privileges.requireSystemPrivilege('AUDIT ANY');
  }

  private expandObjectActions(options: readonly string[], type: string): string[] {
    const allowed = objectActionsFor(type) ?? [];
    const out: string[] = [];
    for (const option of options) {
      if (option === 'ALL') { out.push(...allowed); continue; }
      if (!allowed.includes(option)) throw this.auditFailure(ORACLE_ERRORS.ORA_00956);
      out.push(option);
    }
    return out;
  }

  private objectModes(stmt: AuditStatement): ObjectAuditMode {
    const code = stmt.byMode === 'SESSION' ? 'S' : 'A';
    return {
      success: stmt.whenever === 'NOT SUCCESSFUL' ? '-' : code,
      failure: stmt.whenever === 'SUCCESSFUL' ? '-' : code,
    };
  }

  executeAudit(stmt: AuditStatement): ResultSet {
    const options = (stmt.auditOptions ?? [stmt.auditOption]).map(o => o.toUpperCase());
    const target = this.resolveAuditedObject(stmt);
    this.requireAuditAuthority(stmt, target);
    const catalog = this.catalog;

    if (stmt.onSpecial?.kind === 'DEFAULT') {
      const actions = this.expandObjectActions(options, 'TABLE');
      const mode = this.objectModes(stmt);
      for (const action of actions) catalog.setDefaultObjectAuditOption(action, mode);
      return emptyResult('Audit succeeded.');
    }

    if (target !== null) {
      for (const action of this.expandObjectActions(options, target.type)) {
        catalog.setObjectAuditOption(target.schema, target.name, action, this.objectModes(stmt));
      }
      return emptyResult('Audit succeeded.');
    }

    this.validateStatementAuditOptions(options);
    const mode = stmt.byMode === 'SESSION' ? 'BY SESSION' : 'BY ACCESS';
    const success = stmt.whenever === 'NOT SUCCESSFUL' ? 'NOT SET' : mode;
    const failure = stmt.whenever === 'SUCCESSFUL' ? 'NOT SET' : mode;
    for (const userName of this.auditUsers(stmt)) {
      for (const auditOption of expandAuditOptions(options)) {
        const option = { auditOption, userName, success, failure };
        if (stmt.inSessionCurrent) this.sessionAuditOptions.push(option);
        else catalog.addStmtAuditOption(option);
      }
    }
    return emptyResult('Audit succeeded.');
  }

  executeNoaudit(stmt: NoauditStatement): ResultSet {
    const options = (stmt.auditOptions ?? [stmt.auditOption]).map(o => o.toUpperCase());
    const target = this.resolveAuditedObject(stmt);
    this.requireAuditAuthority(stmt, target);
    const catalog = this.catalog;

    if (stmt.onSpecial?.kind === 'DEFAULT') {
      for (const action of this.expandObjectActions(options, 'TABLE')) catalog.clearDefaultObjectAuditOption(action);
      return emptyResult('Noaudit succeeded.');
    }
    if (target !== null) {
      for (const action of this.expandObjectActions(options, target.type)) {
        catalog.clearObjectAuditOption(target.schema, target.name, action);
      }
      return emptyResult('Noaudit succeeded.');
    }

    this.validateStatementAuditOptions(options);
    for (const userName of this.auditUsers(stmt)) {
      for (const auditOption of expandAuditOptions(options)) catalog.removeStmtAuditOption(auditOption, userName);
    }
    return emptyResult('Noaudit succeeded.');
  }

  // ── Unified audit policies ───────────────────────────────────────

  private get unifiedPolicies(): UnifiedPolicyStore { return this.catalog.unifiedPolicies; }

  private policyClauses(clauses: AuditPolicyClauses | undefined): PolicyAlteration['add'] {
    return clauses ? { ...clauses } : undefined;
  }

  executeCreateAuditPolicy(stmt: CreateAuditPolicyStatement): ResultSet {
    this.privileges.requireSystemPrivilege('AUDIT SYSTEM');
    const hasOption = stmt.privileges.length + stmt.standardActions.length + stmt.objectActions.length
      + stmt.componentActions.length + stmt.roles.length > 0;
    if (!hasOption) throw this.auditFailure(ORACLE_ERRORS.ORA_46356);
    this.unifiedPolicies.create({
      name: stmt.name, privileges: stmt.privileges, standardActions: stmt.standardActions,
      objectActions: stmt.objectActions, componentActions: stmt.componentActions, roles: stmt.roles,
      condition: stmt.condition, evaluation: stmt.evaluation ?? null, onlyToplevel: stmt.onlyToplevel, container: stmt.container,
    });
    return emptyResult('Audit policy created.');
  }

  executeAlterAuditPolicy(stmt: AlterAuditPolicyStatement): ResultSet {
    this.privileges.requireSystemPrivilege('AUDIT SYSTEM');
    this.unifiedPolicies.alter(stmt.name, {
      add: this.policyClauses(stmt.add), drop: this.policyClauses(stmt.drop),
      condition: stmt.condition, onlyToplevel: stmt.onlyToplevel,
    });
    return emptyResult('Audit policy altered.');
  }

  executeDropAuditPolicy(stmt: DropAuditPolicyStatement): ResultSet {
    this.privileges.requireSystemPrivilege('AUDIT SYSTEM');
    this.unifiedPolicies.drop(stmt.name);
    return emptyResult('Audit Policy dropped.');
  }

  executeAuditPolicy(stmt: AuditPolicyStatement): ResultSet {
    this.privileges.requireSystemPrivilege('AUDIT SYSTEM');
    const outcome = {
      success: stmt.whenever !== 'NOT SUCCESSFUL',
      failure: stmt.whenever !== 'SUCCESSFUL',
    };
    const roles = stmt.byGrantedRoles;
    const kind: EnablementKind = stmt.exceptUsers ? 'EXCEPT USER' : roles ? 'BY GRANTED ROLE' : stmt.byUsers ? 'BY USER' : 'ALL USERS';
    const entities = stmt.exceptUsers ?? roles ?? stmt.byUsers ?? [];
    if (stmt.disable) {
      if (stmt.exceptUsers) this.unifiedPolicies.disableExcept(stmt.policyName);
      this.unifiedPolicies.disable(stmt.policyName, stmt.byUsers || roles ? kind : null, entities);
      return emptyResult('Noaudit succeeded.');
    }
    this.unifiedPolicies.enable(stmt.policyName, kind, entities, outcome);
    return emptyResult('Audit succeeded.');
  }

  executeAuditContext(stmt: AuditContextStatement): ResultSet {
    this.privileges.requireSystemPrivilege('AUDIT SYSTEM');
    if (stmt.byUser && !this.catalog.userExists(stmt.byUser)) throw this.auditFailure(ORACLE_ERRORS.ORA_01435).about(stmt.byUser);
    if (stmt.disable) this.unifiedPolicies.noaudit(stmt.namespace, stmt.attributes, stmt.byUser ?? null);
    else this.unifiedPolicies.audit(stmt.namespace, stmt.attributes, stmt.byUser ?? null);
    return emptyResult(stmt.disable ? 'Noaudit succeeded.' : 'Audit succeeded.');
  }

  // ── ADMINISTER KEY MANAGEMENT (TDE) ──────────────────────────────

  executeAdministerKeyManagement(stmt: AdministerKeyManagementStatement): ResultSet {
    this.privileges.requireSystemPrivilege('ADMINISTER KEY MANAGEMENT');
    const catalog = this.catalog;
    const creator = this.context.currentUser;

    switch (stmt.operation) {
      case 'CREATE_KEYSTORE': {
        if (!stmt.location) throw new OracleError(46651, 'keystore location is required');
        catalog.configureTdeWallet(stmt.location, 'PASSWORD');
        return emptyResult('keystore altered.\nThe operation succeeded.');
      }
      case 'OPEN_KEYSTORE': {
        catalog.openTdeWallet();
        return emptyResult('keystore altered.\nThe operation succeeded.');
      }
      case 'CLOSE_KEYSTORE': {
        catalog.closeTdeWallet();
        return emptyResult('keystore altered.\nThe operation succeeded.');
      }
      case 'SET_KEY': {
        const tag = stmt.tag ?? '';
        catalog.addTdeMasterKey(tag, creator);
        return emptyResult('keystore altered.\nThe operation succeeded.');
      }
      case 'CREATE_AUTO_LOGIN_KEYSTORE': {
        const w = catalog.getTdeWallet();
        if (!w) {
          if (!stmt.location) throw new OracleError(46651, 'keystore location is required');
          catalog.configureTdeWallet(stmt.location, 'AUTOLOGIN');
        }
        return emptyResult('keystore altered.\nThe operation succeeded.');
      }
      case 'BACKUP_KEYSTORE':
      case 'MERGE_KEYSTORE':
      case 'EXPORT_KEYS':
      case 'IMPORT_KEYS':
        // No state mutation needed — succeed with the canonical message.
        return emptyResult('keystore altered.\nThe operation succeeded.');
      default:
        return emptyResult('keystore altered.\nThe operation succeeded.');
    }
  }

  // ── COMMENT ON … IS … ────────────────────────────────────────────

  executeComment(stmt: CommentStatement): ResultSet {
    if (stmt.target === 'OPERATOR') throw this.failure(ORACLE_ERRORS.ORA_29807);
    if (stmt.target === 'INDEXTYPE') throw this.failure(ORACLE_ERRORS.ORA_29833);
    if (stmt.target === 'MINING_MODEL') throw this.failure(ORACLE_ERRORS.ORA_40284);
    const written = { schema: this.resolveSchema(stmt.schema), name: stmt.tableName.toUpperCase() };
    const resolved = followSynonyms(this.storage, written, {
      exists: ({ schema: owner, name: object }) => this.storage.tableExists(owner, object) || this.storage.viewExists(owner, object),
      publicFallback: stmt.schema === undefined,
    });
    const schema = resolved.schema;
    // Commenting on a foreign schema requires COMMENT ANY TABLE.
    this.privileges.requireTableOperation(schema, resolved.name, 'COMMENT ANY TABLE', []);
    const tableName = resolved.name;
    const meta = this.storage.getTableMeta(schema, tableName);
    if (meta == null && this.storage.sequenceExists(schema, tableName)) throw this.failure(ORACLE_ERRORS.ORA_02201);
    if (meta == null && !this.grantableObjectExists(schema, tableName)) {
      const viaSynonym = resolved.schema !== written.schema || resolved.name !== written.name;
      throw viaSynonym ? this.failure(ORACLE_ERRORS.ORA_00980) : missingRelation();
    }
    if (stmt.target === 'COLUMN' && stmt.columnName && meta != null && !meta.columns.some(column => column.name.toUpperCase() === stmt.columnName!.toUpperCase())) {
      throw this.failure(ORACLE_ERRORS.ORA_00904, stmt.columnName.toUpperCase());
    }
    if (stmt.target === 'COLUMN' && stmt.columnName) {
      this.catalog.setColumnComment(schema, tableName, stmt.columnName, stmt.text);
    } else {
      this.catalog.setTableComment(schema, tableName, stmt.text);
    }
    return emptyResult('Comment created.');
  }
}
