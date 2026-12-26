import { builtinPackageRegistry, type IPackageRoutine, type PackageCallContext } from './PackageRegistry';
import { administersResourceManager, PRIVILEGE_INTERNALS } from './DbmsResourceManager';
import { OTHER_GROUPS, ResourceManagerRefusal } from '../resource/ResourceManager';
import { RESOURCE_MANAGER_PRIVILEGE } from '../resource/ConsumerGroupPrivileges';
import { packageFailure, withinPackage } from './packageFailure';
import { nullableArgument } from './packageArguments';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';

const PACKAGE = 'DBMS_RESOURCE_MANAGER_PRIVS';
const SYS_ERROR = 'DBMS_SYS_ERROR';
const PRIVILEGE_NAME = 'ADMINISTER_RESOURCE_MANAGER';

const named = (value: string | undefined): string => (nullableArgument(value) ?? '').toUpperCase();
const granted = (value: string | undefined): boolean => named(value) === 'TRUE';

function refused(line: number, message: string): never {
  throw packageFailure(message, withinPackage(PRIVILEGE_INTERNALS, 36), withinPackage(PRIVILEGE_INTERNALS, 85), withinPackage(PACKAGE, line));
}

function requirePrincipal(ctx: PackageCallContext, name: string, line: number): void {
  const { catalog } = ctx.services;
  if (catalog && name !== 'PUBLIC' && !catalog.userExists(name) && !catalog.roleExists(name)) refused(line, oracleError(ORACLE_ERRORS.ORA_29393, name));
}

function switchableGroup(ctx: PackageCallContext, given: string | undefined, line: number): string {
  try {
    const group = ctx.services.resourceManager!.requireSwitchableGroup(named(given));
    if (group === OTHER_GROUPS) refused(line, oracleError(ORACLE_ERRORS.ORA_29397, group));
    return group;
  } catch (failure) {
    if (failure instanceof ResourceManagerRefusal) refused(line, failure.lines[0]);
    throw failure;
  }
}

class GrantSwitchConsumerGroup implements IPackageRoutine {
  readonly fullName = `${PACKAGE}.GRANT_SWITCH_CONSUMER_GROUP`;
  readonly parameters = ['GRANTEE_NAME', 'CONSUMER_GROUP', 'GRANT_OPTION'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const { resourceManager } = ctx.services;
    if (!resourceManager) return null;
    const grantee = named(args[0]);
    if (grantee === '') throw packageFailure(oracleError(ORACLE_ERRORS.ORA_29355, 'GRANTEE_NAME'), withinPackage(SYS_ERROR, 86), withinPackage(PACKAGE, 81));
    const group = switchableGroup(ctx, args[1], 96);
    requirePrincipal(ctx, grantee, 96);
    const grantor = ctx.session.currentUser;
    const mayGrant = administersResourceManager(ctx)
      || resourceManager.switchGrantsHeld().some(grant => grant.grantee === grantor && grant.group === group && grant.grantOption);
    if (!mayGrant) refused(96, ORACLE_ERRORS.ORA_01031);
    resourceManager.grantSwitch(grantee, group, granted(args[2]), grantor);
    return null;
  }
}

class RevokeSwitchConsumerGroup implements IPackageRoutine {
  readonly fullName = `${PACKAGE}.REVOKE_SWITCH_CONSUMER_GROUP`;
  readonly parameters = ['REVOKEE_NAME', 'CONSUMER_GROUP'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const { resourceManager } = ctx.services;
    if (!resourceManager) return null;
    const revokee = named(args[0]);
    const group = switchableGroup(ctx, args[1], 114);
    requirePrincipal(ctx, revokee, 114);
    const revoker = ctx.session.currentUser;
    if (revokee === revoker) refused(114, ORACLE_ERRORS.ORA_01749);
    const held = resourceManager.switchGrantsHeld().find(grant => grant.grantee === revokee && grant.group === group);
    if (held === undefined || (held.grantor !== revoker && !administersResourceManager(ctx))) refused(114, ORACLE_ERRORS.ORA_01927);
    resourceManager.revokeSwitch(revokee, group);
    return null;
  }
}

function requirePrivilegeName(given: string | undefined, line: number): void {
  const name = nullableArgument(given);
  if (name === null || name.toUpperCase() === PRIVILEGE_NAME) return;
  throw packageFailure(ORACLE_ERRORS.ORA_29398, withinPackage(SYS_ERROR, 79), withinPackage(PACKAGE, 14), withinPackage(PACKAGE, line));
}

function requireGrantorOfPrivilege(ctx: PackageCallContext, line: number): void {
  const { catalog } = ctx.services;
  const user = ctx.session.currentUser;
  const holdsWithAdmin = user === 'SYS' || catalog?.getSecurityEngine()?.privileges.canGrantAny(user) === true
    || catalog?.getSysPrivilegeGrants().some(grant => grant.grantee === user && grant.privilege === RESOURCE_MANAGER_PRIVILEGE && grant.grantable) === true;
  if (!holdsWithAdmin) refused(line, ORACLE_ERRORS.ORA_01031);
}

class GrantSystemPrivilege implements IPackageRoutine {
  readonly fullName = `${PACKAGE}.GRANT_SYSTEM_PRIVILEGE`;
  readonly parameters = ['GRANTEE_NAME', 'PRIVILEGE_NAME', 'ADMIN_OPTION'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    requirePrivilegeName(args[1], 38);
    requireGrantorOfPrivilege(ctx, 46);
    requirePrincipal(ctx, named(args[0]), 46);
    ctx.services.catalog?.grantSystemPrivilege(named(args[0]), RESOURCE_MANAGER_PRIVILEGE, granted(args[2]));
    return null;
  }
}

class RevokeSystemPrivilege implements IPackageRoutine {
  readonly fullName = `${PACKAGE}.REVOKE_SYSTEM_PRIVILEGE`;
  readonly parameters = ['REVOKEE_NAME', 'PRIVILEGE_NAME'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const revokee = named(args[0]);
    const { catalog } = ctx.services;
    requirePrivilegeName(args[1], 66);
    requireGrantorOfPrivilege(ctx, 67);
    requirePrincipal(ctx, revokee, 67);
    if (catalog?.getSysPrivilegeGrants().some(grant => grant.grantee === revokee && grant.privilege === RESOURCE_MANAGER_PRIVILEGE) !== true) {
      refused(67, oracleError(ORACLE_ERRORS.ORA_01952, revokee));
    }
    catalog.revokeSystemPrivilege(revokee, RESOURCE_MANAGER_PRIVILEGE);
    return null;
  }
}

export class DbmsResourceManagerPrivs {
  static register(): void {
    for (const routine of [new GrantSwitchConsumerGroup(), new RevokeSwitchConsumerGroup(), new GrantSystemPrivilege(), new RevokeSystemPrivilege()]) {
      builtinPackageRegistry.register(routine);
    }
  }
}
