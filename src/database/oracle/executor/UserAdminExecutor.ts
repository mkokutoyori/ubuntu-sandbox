/**
 * UserAdminExecutor — DCL handlers for the user/role/profile lifecycle.
 *
 * Extracted from the OracleExecutor god class (backlog O7). Owns:
 * CREATE/ALTER/DROP USER, CREATE/DROP ROLE, CREATE/ALTER/DROP PROFILE,
 * and the `oracle.user.activity` event emission tied to that lifecycle.
 *
 * Statement-level concerns (DDL implicit COMMIT, dispatch) stay in
 * OracleExecutor; this class only enforces Oracle semantics for its
 * statement family (ORA-01918/01920/01921/02379/02380/28003/28009…).
 */



import type { ExecutionContext } from '../../engine/executor/BaseExecutor';
import { type ResultSet, emptyResult } from '../../engine/executor/ResultSet';
import type {
  CreateUserStatement, AlterUserStatement, DropUserStatement,
  CreateRoleStatement, AlterRoleStatement, DropRoleStatement,
  CreateProfileStatement, AlterProfileStatement, AlterResourceCostStatement, DropProfileStatement,
} from '../../engine/parser/ASTNode';
import { ORACLE_ERRORS, oracleError, oracleErrorCode } from '../OracleConfig';
import { oracleFailure } from '../OracleFailure';
import { ORACLE_MAINTAINED_USERS, ORACLE_MAINTAINED_ROLES } from '../security/OracleMaintainedAccounts';
import { validateProfileLimits } from '../security/ProfileLimitValidator';
import { OracleError } from '../../engine/types/DatabaseError';
import type { OracleStorage } from '../OracleStorage';
import type { OracleCatalog } from '../OracleCatalog';
import type { OracleInstance } from '../OracleInstance';
import type { PrivilegeEnforcer } from '../security/PrivilegeEnforcer';
import type { UserActivityKind } from '../events';
import { hostNowDate } from '../time/OracleHostClock';


export interface UserAdminDeps {
  storage: OracleStorage;
  catalog: OracleCatalog;
  instance: OracleInstance;
  context: ExecutionContext;
  privileges: PrivilegeEnforcer;
  /** Numeric session id of the executing SQL*Plus/database session. */
  getSessionId: () => number;
}

const PASSWORD_VERIFIER = /^(?:[0-9A-F]{16}|S:[0-9A-F]{60}|T:[0-9A-F]{160})(?:;(?:[0-9A-F]{16}|S:[0-9A-F]{60}|T:[0-9A-F]{160}))*$/;

export class UserAdminExecutor {
  constructor(private readonly deps: UserAdminDeps) {}

  private get catalog(): OracleCatalog { return this.deps.catalog; }
  private get privileges(): PrivilegeEnforcer { return this.deps.privileges; }
  private get context(): ExecutionContext { return this.deps.context; }

  // ── Users ─────────────────────────────────────────────────────────

  private assertTablespaces(
    defaultTablespace: string | undefined, temporaryTablespace: string | undefined, quotas: ReadonlyArray<{ tablespace: string }> | undefined,
  ): void {
    const storage = this.deps.storage;
    const requireExisting = (name: string): void => {
      if (!storage.tablespaceExists(name.toUpperCase())) throw new OracleError(959, `tablespace '${name.toUpperCase()}' does not exist`);
    };
    if (defaultTablespace) {
      requireExisting(defaultTablespace);
      if (storage.getTablespace(defaultTablespace.toUpperCase())?.type === 'TEMPORARY') throw oracleFailure(ORACLE_ERRORS.ORA_12910);
    }
    if (temporaryTablespace) {
      requireExisting(temporaryTablespace);
      if (storage.getTablespace(temporaryTablespace.toUpperCase())?.type !== 'TEMPORARY') {
        throw new OracleError(10615, 'Invalid tablespace type for temporary tablespace');
      }
    }
    for (const quota of quotas ?? []) {
      requireExisting(quota.tablespace);
      const type = storage.getTablespace(quota.tablespace.toUpperCase())?.type;
      if (type === 'TEMPORARY' || type === 'UNDO') throw oracleFailure(ORACLE_ERRORS.ORA_30041);
    }
  }

  private requireOldPassword(username: string, given: string | undefined, profileName: string, ownPassword: boolean): void {
    if (given !== undefined) {
      if (given !== this.catalog.getStoredPassword(username)) throw oracleFailure(ORACLE_ERRORS.ORA_28008);
      return;
    }
    const verified = this.catalog.getSecurityEngine()?.profiles.passwordVerifyFunction(profileName) ?? null;
    if (ownPassword && verified !== null && !this.privileges.holdsSystemPrivilege('ALTER USER')) throw oracleFailure(ORACLE_ERRORS.ORA_28221);
  }

  private requireVerifyFunction(limits: ReadonlyMap<string, string>): void {
    const name = limits.get('PASSWORD_VERIFY_FUNCTION');
    if (name !== undefined) this.catalog.getSecurityEngine()?.requireVerifyFunction(name);
  }

  executeCreateUser(stmt: CreateUserStatement): ResultSet {
    this.privileges.requireSystemPrivilege('CREATE USER');
    const catalog = this.catalog;
    if (stmt.username.toUpperCase() === 'PUBLIC') throw oracleFailure(ORACLE_ERRORS.ORA_01935);
    if (stmt.passwordByHash === true && !PASSWORD_VERIFIER.test(stmt.password ?? '')) throw oracleFailure(ORACLE_ERRORS.ORA_02153);
    if (stmt.username === '' || stmt.password === '') throw oracleFailure(ORACLE_ERRORS.ORA_01741);
    const profileName = (stmt.profile || 'DEFAULT').toUpperCase();
    if (stmt.profile && !catalog.profileExists(profileName)) {
      throw new OracleError(2380, `profile ${profileName} does not exist`);
    }
    if (catalog.userExists(stmt.username) || catalog.roleExists(stmt.username)) {
      throw new OracleError(1920, `user name '${stmt.username.toUpperCase()}' conflicts with another user or role name`);
    }
    this.assertTablespaces(stmt.defaultTablespace, stmt.temporaryTablespace, stmt.quota);
    const username = stmt.username.toUpperCase();
    const authType = stmt.authenticationKind ?? (stmt.password ? 'PASSWORD' : 'PASSWORD');
    // Reject weak passwords up-front when the chosen profile carries a
    // PASSWORD_VERIFY_FUNCTION. Real Oracle calls the verifier before
    // creating the row, so the user is never persisted.
    if (authType === 'PASSWORD' && stmt.password && stmt.passwordByHash !== true) {
      catalog.getSecurityEngine()?.requireAcceptablePassword(username, stmt.password, profileName);
    }
    catalog.createUser({
      username,
      userId: catalog.allocateUserId(),
      defaultTablespace: stmt.defaultTablespace?.toUpperCase() || this.deps.instance.getDefaultTablespace('PERMANENT'),
      temporaryTablespace: stmt.temporaryTablespace?.toUpperCase() || this.deps.instance.getDefaultTablespace('TEMPORARY'),
      accountStatus: stmt.accountLocked ? 'LOCKED' : 'OPEN',
      lockDate: stmt.accountLocked ? hostNowDate() : null,
      expiryDate: null,
      created: hostNowDate(),
      profile: profileName,
      authenticationType: authType,
      externalName: stmt.externalName,
    });
    if (authType === 'PASSWORD' && stmt.password) {
      catalog.setPassword(username, stmt.password);
      if (stmt.passwordByHash !== true) catalog.getSecurityEngine()?.recordPassword(username, stmt.password, profileName);
    }
    if ((authType === 'GLOBAL' || authType === 'EXTERNAL') && stmt.externalName) {
      catalog.setExternalName(username, stmt.externalName);
    }
    if (stmt.passwordExpired) {
      catalog.getSecurityEngine()?.passwords.expirePassword(username);
    }
    // Apply tablespace quotas
    if (stmt.quota && stmt.quota.length > 0) {
      catalog.getSecurityEngine()?.applyQuotas(username, stmt.quota);
    }
    catalog.grantTablePrivilege('PUBLIC', 'INHERIT PRIVILEGES', 'SYS', username, false, username);
    this.deps.storage.ensureSchema(username);
    this.emitUserActivity(username, 'CREATED', { profile: profileName, authType });
    return emptyResult('User created.');
  }

  executeAlterUser(stmt: AlterUserStatement): ResultSet {
    const catalog = this.catalog;
    const username = stmt.username.toUpperCase();
    if (!catalog.userExists(username)) {
      // ALTER USER on a non-existent user is ORA-01918 (user does not
      // exist) — distinct from the generic ORA-01917 (user or role).
      throw new OracleError(1918, `user '${username}' does not exist`);
    }

    if (stmt.passwordByHash === true && !PASSWORD_VERIFIER.test(stmt.password ?? '')) throw oracleFailure(ORACLE_ERRORS.ORA_02153);
    if (stmt.password === '') throw oracleFailure(ORACLE_ERRORS.ORA_01741);

    // Users may always alter their own password; any other ALTER USER needs ALTER USER priv.
    const isSelfPasswordChange =
      username === this.context.currentUser &&
      stmt.password !== undefined &&
      !stmt.accountLock && !stmt.accountUnlock && !stmt.passwordExpire &&
      !stmt.defaultTablespace && !stmt.temporaryTablespace &&
      !stmt.profile && (!stmt.quota || stmt.quota.length === 0);
    if (!isSelfPasswordChange) {
      this.privileges.requireSystemPrivilege('ALTER USER');
    }

    this.assertTablespaces(stmt.defaultTablespace, stmt.temporaryTablespace, stmt.quota);
    if (stmt.accountLock && username === 'SYS') {
      throw new OracleError(40365, 'cannot lock SYS user in current password file format');
    }
    const engine = catalog.getSecurityEngine();
    const user = catalog.getUser(username);

    if (stmt.password) {
      const profileName = user?.profile ?? 'DEFAULT';
      // IDENTIFIED BY VALUES '<hash>' bypasses password verification —
      // the value is an opaque verifier already produced by Oracle.
      if (stmt.passwordByHash) {
        catalog.setPassword(username, stmt.password);
        if (user) {
          user.authenticationType = 'PASSWORD';
          user.externalName = undefined;
        }
      } else {
        this.requireOldPassword(username, stmt.replacePassword, profileName, isSelfPasswordChange);
        catalog.changeUserPassword(username, stmt.password, stmt.replacePassword);
      }
      this.emitUserActivity(username, 'PASSWORD_CHANGED', { profile: profileName });
    } else if (stmt.authenticationKind && user) {
      user.authenticationType = stmt.authenticationKind;
      if (stmt.authenticationKind === 'NONE') catalog.forgetPassword(username);
      if (stmt.externalName !== undefined) {
        user.externalName = stmt.externalName;
        catalog.setExternalName(username, stmt.externalName);
      } else if (stmt.authenticationKind === 'EXTERNAL') {
        // Bare IDENTIFIED EXTERNALLY — clear any prior principal.
        user.externalName = undefined;
      }
    }
    if (stmt.accountLock) {
      catalog.lockUser(username);
      // A DBA lock is permanent until ACCOUNT UNLOCK — never auto-released.
      engine?.loginTracker.lockAccount(username, 'DBA');
      this.emitUserActivity(username, 'LOCKED', { by: 'ALTER USER' });
    }
    if (stmt.accountUnlock) {
      catalog.unlockUser(username);
      engine?.loginTracker.unlockAccount(username);
      this.emitUserActivity(username, 'UNLOCKED', { by: 'ALTER USER' });
    }
    if (stmt.passwordExpire) {
      if (user !== undefined && user.authenticationType !== 'PASSWORD') throw oracleFailure(ORACLE_ERRORS.ORA_28010);
      engine?.passwords.expirePassword(username);
      this.emitUserActivity(username, 'PASSWORD_EXPIRED', {});
      // Do NOT set accountStatus here — dbaUsers() derives the combined status
      // from PasswordManager + lock state to handle EXPIRED & LOCKED correctly.
    }
    if (stmt.defaultTablespace && user) {
      user.defaultTablespace = stmt.defaultTablespace.toUpperCase();
    }
    if (stmt.temporaryTablespace && user) {
      user.temporaryTablespace = stmt.temporaryTablespace.toUpperCase();
    }
    if (stmt.profile) {
      const profileName = stmt.profile.toUpperCase();
      if (!catalog.profileExists(profileName)) {
        throw new OracleError(2380, `profile ${profileName} does not exist`);
      }
      if (user) user.profile = profileName;
    }
    if (stmt.quota && stmt.quota.length > 0) {
      engine?.applyQuotas(username, stmt.quota);
    }
    if (stmt.defaultRoleSpec) {
      const held = new Set(catalog.getRoleGrants().filter(grant => grant.grantee === username.toUpperCase()).map(grant => grant.role));
      for (const role of stmt.defaultRoleSpec.roles) {
        const upperRole = role.toUpperCase();
        if (!catalog.roleExists(upperRole)) throw oracleFailure(ORACLE_ERRORS.ORA_01919, upperRole);
        if (!held.has(upperRole)) throw oracleFailure(ORACLE_ERRORS.ORA_01955, upperRole);
      }
      catalog.setDefaultRoleSpec(username, stmt.defaultRoleSpec);
    }
    if (stmt.proxy) {
      const proxyName = stmt.proxy.proxy.toUpperCase();
      if (username === 'SYS' || proxyName === 'SYS') throw oracleFailure(ORACLE_ERRORS.ORA_28154, 'SYS');
      if (!catalog.userExists(proxyName)) {
        throw new OracleError(1918, `user '${proxyName}' does not exist`);
      }
      if (stmt.proxy.mode === 'GRANT') {
        const roles = (stmt.proxy.roles ?? []).map(({ name, offset }) => ({ role: name.toUpperCase(), offset }));
        for (const { role, offset } of roles) {
          if (catalog.getRoleGrants().some(g => g.grantee === username && g.role === role)) continue;
          const refusal = oracleError(ORACLE_ERRORS.ORA_01924, role);
          throw new OracleError(oracleErrorCode(refusal), refusal.replace(/^ORA-\d+: /, ''), catalog.roleExists(role) ? 0 : offset);
        }
        catalog.grantProxy({
          client: username, proxy: proxyName, roleMode: stmt.proxy.roleMode ?? 'ALL', roles: roles.map(({ role }) => role),
          authenticationRequired: stmt.proxy.authenticationRequired === true,
        });
      } else if (!catalog.revokeProxy(username, proxyName)) {
        throw new OracleError(38470, 'A proxy connection cannot be revoked if it was not granted first.');
      }
    }
    if (stmt.proxyOnlyConnect) catalog.setProxyOnlyConnect(username);
    return emptyResult('User altered.');
  }

  executeDropUser(stmt: DropUserStatement): ResultSet {
    this.privileges.requireSystemPrivilege('DROP USER');
    const catalog = this.catalog;
    const username = stmt.username.toUpperCase();
    if (username === 'PUBLIC') throw oracleFailure(ORACLE_ERRORS.ORA_01935);
    if (ORACLE_MAINTAINED_USERS.has(username)) {
      throw new OracleError(28050, 'The specified database user or role cannot be dropped.');
    }
    if (!catalog.userExists(username)) {
      throw new OracleError(1918, `user '${username}' does not exist`);
    }
    const storage = this.deps.storage;
    const tables = storage.getTableNames(username);
    const views = storage.getAllViews().filter(v => v.schema === username).map(v => v.name);
    const sequences = storage.getAllSequences().filter(q => q.schema === username).map(q => q.sequence.name);
    const units = catalog.getStoredUnits().filter(u => u.schema === username);
    const indexes = storage.getIndexes(username).filter(index => index.tableSchema !== undefined);
    const clusters = storage.getAllClusters().filter(cluster => cluster.schema === username).map(cluster => cluster.name);
    const owned = clusters.length + indexes.length + tables.length + views.length + sequences.length + units.length;
    if (owned > 0 && !stmt.cascade) throw new OracleError(1922, oracleError(ORACLE_ERRORS.ORA_01922, username).replace(/^ORA-\d+: /, ''));
    for (const index of indexes) storage.dropIndex(username, index.name);
    for (const name of tables) if (storage.tableExists(username, name)) storage.dropTable(username, name);
    for (const name of clusters) storage.dropCluster(username, name);
    for (const name of views) storage.dropView(username, name);
    for (const name of sequences) storage.dropSequence(username, name);
    for (const synonym of storage.getAllSynonyms().filter(s => !s.isPublic && s.owner === username)) storage.dropSynonym(synonym.owner, synonym.name);
    catalog.forgetMaterializedViewsOf(username);
    catalog.dropStoredUnitsOf(username);
    catalog.forgetCompilationErrorsOf(username);
    const killedSids = catalog.getSecurityEngine()?.dropUserCleanup(username) ?? [];
    for (const sid of killedSids) this.deps.instance.releaseServerProcess(sid);
    catalog.dropUser(username);
    this.deps.instance.networkAcls.removePrincipal(username);
    this.deps.instance.resourceManager.forgetPrincipal(username);
    this.deps.instance.advisorTasks.dropOwnedBy(username);
    this.emitUserActivity(username, 'DROPPED', {});
    return emptyResult('User dropped.');
  }

  // ── Roles ─────────────────────────────────────────────────────────

  executeCreateRole(stmt: CreateRoleStatement): ResultSet {
    this.privileges.requireSystemPrivilege('CREATE ROLE');
    const catalog = this.catalog;
    const upper = stmt.name.toUpperCase();
    if (stmt.name === '') throw oracleFailure(ORACLE_ERRORS.ORA_01741);
    if (upper === 'PUBLIC' || catalog.roleExists(upper) || catalog.userExists(upper)) {
      throw new OracleError(1921, `role name '${upper}' conflicts with another user or role name`);
    }
    const authKind = stmt.authenticationKind ?? 'NONE';
    catalog.createRole(stmt.name, authKind, stmt.applicationPackage ? { schema: stmt.applicationSchema ?? this.context.currentSchema ?? this.context.currentUser, package: stmt.applicationPackage } : undefined);
    if (authKind === 'PASSWORD' && stmt.password) {
      catalog.setRolePassword(stmt.name, stmt.password);
    }
    catalog.grantRole(this.context.currentUser, upper, true);
    return emptyResult('Role created.');
  }

  private requireRoleAdministration(role: string, anyPrivilege: string): void {
    if (this.catalog.getRoleGrants().some(g => g.grantee === this.context.currentUser.toUpperCase() && g.role === role && g.adminOption)) return;
    try {
      this.privileges.requireSystemPrivilege(anyPrivilege);
    } catch {
      const message = oracleError(ORACLE_ERRORS.ORA_01924, role);
      throw new OracleError(oracleErrorCode(message), message.replace(/^ORA-\d+: /, ''), 0);
    }
  }

  executeAlterRole(stmt: AlterRoleStatement): ResultSet {
    const catalog = this.catalog;
    const upper = stmt.name.toUpperCase();
    if (!catalog.roleExists(upper)) {
      try {
        this.privileges.requireSystemPrivilege('ALTER ANY ROLE');
      } catch {
        throw oracleFailure(ORACLE_ERRORS.ORA_01924, upper);
      }
      throw new OracleError(1919, oracleError(ORACLE_ERRORS.ORA_01919, upper).replace(/^ORA-\d+: /, ''));
    }
    this.requireRoleAdministration(upper, 'ALTER ANY ROLE');
    const grantedToARole = catalog.getAllRoles().some(role => catalog.getSecurityEngine()?.privileges.getGrantedRoles(role.name).includes(upper) === true);
    if (stmt.authenticationKind !== undefined && stmt.authenticationKind !== 'NONE' && grantedToARole) throw oracleFailure(ORACLE_ERRORS.ORA_28404);
    catalog.createRole(upper, stmt.authenticationKind, stmt.applicationPackage ? { schema: stmt.applicationSchema ?? this.context.currentSchema ?? this.context.currentUser, package: stmt.applicationPackage } : undefined);
    if (stmt.authenticationKind === 'PASSWORD' && stmt.password) catalog.setRolePassword(upper, stmt.password);
    else catalog.clearRolePassword(upper);
    return emptyResult('Role altered.');
  }

  executeDropRole(stmt: DropRoleStatement): ResultSet {
    const catalog = this.catalog;
    const upperName = stmt.name.toUpperCase();
    if (!catalog.roleExists(stmt.name) && upperName !== 'PUBLIC') {
      try {
        this.privileges.requireSystemPrivilege('DROP ANY ROLE');
      } catch {
        throw oracleFailure(ORACLE_ERRORS.ORA_01924, upperName);
      }
    }
    this.requireRoleAdministration(upperName, 'DROP ANY ROLE');
    if (upperName === 'PUBLIC') throw oracleFailure(ORACLE_ERRORS.ORA_01937);
    if (!catalog.roleExists(stmt.name)) {
      throw oracleFailure(ORACLE_ERRORS.ORA_01919, upperName);
    }
    if (ORACLE_MAINTAINED_ROLES.has(upperName)) {
      throw new OracleError(28014, 'cannot drop administrative user or role');
    }
    catalog.dropRole(stmt.name);
    this.deps.instance.resourceManager.forgetPrincipal(upperName);
    return emptyResult('Role dropped.');
  }

  // ── Profiles ──────────────────────────────────────────────────────

  executeCreateProfile(stmt: CreateProfileStatement): ResultSet {
    this.privileges.requireSystemPrivilege('CREATE PROFILE');
    if (this.catalog.profileExists(stmt.profileName)) {
      throw new OracleError(2379, `profile ${stmt.profileName.toUpperCase()} already exists`);
    }
    validateProfileLimits(stmt.limits);
    this.requireVerifyFunction(stmt.limits);
    this.catalog.createProfile(stmt.profileName, stmt.limits);
    return emptyResult('Profile created.');
  }

  executeAlterProfile(stmt: AlterProfileStatement): ResultSet {
    this.privileges.requireSystemPrivilege('ALTER PROFILE');
    if (!this.catalog.profileExists(stmt.profileName)) {
      throw new OracleError(2380, `profile ${stmt.profileName.toUpperCase()} does not exist`);
    }
    validateProfileLimits(stmt.limits);
    this.requireVerifyFunction(stmt.limits);
    this.catalog.alterProfile(stmt.profileName, stmt.limits);
    return emptyResult('Profile altered.');
  }

  executeAlterResourceCost(stmt: AlterResourceCostStatement): ResultSet {
    this.privileges.requireSystemPrivilege('ALTER RESOURCE COST');
    const engine = this.catalog.getSecurityEngine();
    const known = engine?.profiles.getResourceCosts();
    for (const [name, value] of stmt.costs) {
      const unitCost = Number(value);
      if (!known?.has(name.toUpperCase()) || !Number.isInteger(unitCost) || unitCost < 0) {
        throw new OracleError(905, 'missing keyword');
      }
    }
    for (const [name, value] of stmt.costs) engine!.profiles.setResourceCost(name, Number(value));
    return emptyResult('Resource cost altered.');
  }

  executeDropProfile(stmt: DropProfileStatement): ResultSet {
    this.privileges.requireSystemPrivilege('DROP PROFILE');
    if (stmt.profileName.toUpperCase() === 'DEFAULT') throw new OracleError(931, 'missing identifier');
    if (!this.catalog.profileExists(stmt.profileName)) {
      throw new OracleError(2380, `profile ${stmt.profileName.toUpperCase()} does not exist`);
    }
    const assigned = this.catalog.getAllUsers().filter(u => u.profile.toUpperCase() === stmt.profileName.toUpperCase());
    if (assigned.length > 0 && stmt.cascade !== true) {
      const message = oracleError(ORACLE_ERRORS.ORA_02382, stmt.profileName.toUpperCase());
      throw new OracleError(oracleErrorCode(message), message.replace(/^ORA-\d+: /, ''));
    }
    for (const user of assigned) user.profile = 'DEFAULT';
    this.catalog.dropProfile(stmt.profileName);
    return emptyResult('Profile dropped.');
  }

  // ── Events ────────────────────────────────────────────────────────

  /** Publish an `oracle.user.activity` event onto the instance bus. */
  private emitUserActivity(
    username: string,
    kind: UserActivityKind,
    detail: Record<string, string | number | boolean>,
  ): void {
    const { instance } = this.deps;
    instance.getBus().publish({
      topic: 'oracle.user.activity',
      payload: {
        deviceId: instance.getDeviceId(), sid: instance.config.sid,
        username: username.toUpperCase(), kind,
        sessionId: this.deps.getSessionId(),
        performedBy: this.context.currentSchema,
        detail, timestamp: hostNowDate(),
      },
    });
  }
}
