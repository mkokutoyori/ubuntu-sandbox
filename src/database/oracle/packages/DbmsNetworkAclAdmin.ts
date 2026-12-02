import { builtinPackageRegistry, type IPackageRoutine, type PackageCallContext } from './PackageRegistry';
import { NetworkAclError, type NetworkAclManager } from '../security/NetworkAclManager';
import { OracleError } from '../../engine/types/DatabaseError';
import { ORACLE_ERRORS, oracleError, oracleErrorCode } from '../OracleConfig';

function failure(template: string, ...values: (string | number)[]): OracleError {
  const message = oracleError(template, ...values);
  return new OracleError(oracleErrorCode(message), message);
}

function manager(ctx: PackageCallContext): NetworkAclManager {
  const acls = ctx.services.networkAcls;
  if (!acls) throw new OracleError(6550, 'DBMS_NETWORK_ACL_ADMIN is not available');
  return acls;
}

function translated(error: unknown): never {
  if (!(error instanceof NetworkAclError)) throw error;
  switch (error.fault) {
    case 'ACL_NOT_FOUND': throw failure(ORACLE_ERRORS.ORA_46114, error.aclName);
    case 'ACL_EXISTS': throw failure(ORACLE_ERRORS.ORA_46212);
    case 'INVALID_PRIVILEGE': throw failure(ORACLE_ERRORS.ORA_24245);
    case 'INVALID_HOST_OR_PORT': throw failure(ORACLE_ERRORS.ORA_24244);
    case 'NOT_REVOKABLE': throw failure(ORACLE_ERRORS.ORA_01927);
  }
}

function guarded<T>(action: () => T): T {
  try {
    return action();
  } catch (error) {
    return translated(error);
  }
}

const isNull = (value: string | undefined): boolean => value === undefined || value.trim() === '' || /^NULL$/i.test(value.trim());

const text = (value: string | undefined): string => (isNull(value) ? '' : value!.trim().replace(/^'(.*)'$/s, '$1').replace(/''/g, "'"));

const nullable = (value: string | undefined): string | null => (isNull(value) ? null : text(value));

const flag = (value: string | undefined, fallback: boolean): boolean => (isNull(value) ? fallback : /^(TRUE|1)$/i.test(value!.trim()));

const port = (value: string | undefined): number | null => (isNull(value) ? null : Number(value));

function principalExists(ctx: PackageCallContext, principal: string): boolean {
  const name = principal.toUpperCase();
  const catalog = ctx.services.catalog;
  return name === 'PUBLIC' || !!catalog && (catalog.userExists(name) || catalog.roleExists(name));
}

function requirePrincipal(ctx: PackageCallContext, principal: string): string {
  if (!principalExists(ctx, principal)) throw failure(ORACLE_ERRORS.ORA_46238, `"${principal.toUpperCase()}"`);
  return principal.toUpperCase();
}

function parseAce(raw: string | undefined): { principal: string; privileges: string[]; granted: boolean } {
  const source = raw ?? '';
  const list = /privilege_list\s*=>\s*xs\$name_list\s*\(([^)]*)\)/i.exec(source)?.[1] ?? '';
  const name = /principal_name\s*=>\s*'((?:[^']|'')*)'/i.exec(source)?.[1] ?? '';
  const granted = /granted\s*=>\s*(\w+)/i.exec(source)?.[1];
  return {
    principal: name.replace(/''/g, "'"),
    privileges: [...list.matchAll(/'((?:[^']|'')*)'/g)].map(m => m[1].replace(/''/g, "'")),
    granted: granted === undefined ? true : /^TRUE$/i.test(granted),
  };
}

const DATE_PARAMS = ['START_DATE', 'END_DATE'] as const;

const ROUTINES: readonly IPackageRoutine[] = [
  {
    fullName: 'DBMS_NETWORK_ACL_ADMIN.CREATE_ACL',
    parameters: ['ACL', 'DESCRIPTION', 'PRINCIPAL', 'IS_GRANT', 'PRIVILEGE', ...DATE_PARAMS],
    invoke(a, ctx) {
      const acls = manager(ctx);
      const principal = requirePrincipal(ctx, text(a[2]));
      guarded(() => acls.createAcl(text(a[0]), text(a[1]), principal, flag(a[3], true), text(a[4]), null, null));
      return null;
    },
  },
  {
    fullName: 'DBMS_NETWORK_ACL_ADMIN.DROP_ACL',
    parameters: ['ACL'],
    invoke(a, ctx) {
      guarded(() => manager(ctx).dropAcl(text(a[0])));
      return null;
    },
  },
  {
    fullName: 'DBMS_NETWORK_ACL_ADMIN.ASSIGN_ACL',
    parameters: ['ACL', 'HOST', 'LOWER_PORT', 'UPPER_PORT'],
    invoke(a, ctx) {
      guarded(() => manager(ctx).assignAcl(text(a[0]), text(a[1]), port(a[2]), port(a[3])));
      return null;
    },
  },
  {
    fullName: 'DBMS_NETWORK_ACL_ADMIN.UNASSIGN_ACL',
    parameters: ['ACL', 'HOST', 'LOWER_PORT', 'UPPER_PORT'],
    invoke(a, ctx) {
      guarded(() => manager(ctx).unassignAcl(nullable(a[0]), nullable(a[1]), port(a[2]), port(a[3])));
      return null;
    },
  },
  {
    fullName: 'DBMS_NETWORK_ACL_ADMIN.ADD_PRIVILEGE',
    parameters: ['ACL', 'PRINCIPAL', 'IS_GRANT', 'PRIVILEGE', 'POSITION', ...DATE_PARAMS],
    invoke(a, ctx) {
      const acls = manager(ctx);
      guarded(() => acls.requireAcl(text(a[0])));
      const principal = requirePrincipal(ctx, text(a[1]));
      guarded(() => acls.addPrivilege(text(a[0]), principal, flag(a[2], true), text(a[3]), null, null));
      return null;
    },
  },
  {
    fullName: 'DBMS_NETWORK_ACL_ADMIN.DELETE_PRIVILEGE',
    parameters: ['ACL', 'PRINCIPAL', 'IS_GRANT', 'PRIVILEGE'],
    invoke(a, ctx) {
      guarded(() => manager(ctx).deletePrivilege(text(a[0]), text(a[1]), isNull(a[2]) ? null : flag(a[2], true), nullable(a[3])));
      return null;
    },
  },
  {
    fullName: 'DBMS_NETWORK_ACL_ADMIN.CHECK_PRIVILEGE',
    parameters: ['ACL', 'USER', 'PRIVILEGE'],
    returnType: 'NUMBER',
    invoke(a, ctx) {
      const result = guarded(() => manager(ctx).checkPrivilege(text(a[0]), text(a[1]), text(a[2])));
      return result === null ? null : String(result);
    },
  },
  {
    fullName: 'DBMS_NETWORK_ACL_ADMIN.APPEND_HOST_ACE',
    parameters: ['HOST', 'LOWER_PORT', 'UPPER_PORT', 'ACE'],
    invoke(a, ctx) {
      const acls = manager(ctx);
      const ace = parseAce(a[3]);
      const lower = port(a[1]);
      const upper = port(a[2]);
      const reserved = guarded(() => (acls.hasHostEntry(text(a[0]), lower, upper) ? undefined : acls.generatedName()));
      if (reserved !== undefined && !principalExists(ctx, ace.principal)) throw failure(ORACLE_ERRORS.ORA_46215, 'SYS', reserved);
      const principal = requirePrincipal(ctx, ace.principal);
      guarded(() => acls.appendHostAce(text(a[0]), port(a[1]), port(a[2]), [{ principal, privileges: ace.privileges, granted: ace.granted, start: null, end: null }], reserved));
      return null;
    },
  },
  {
    fullName: 'DBMS_NETWORK_ACL_ADMIN.REMOVE_HOST_ACE',
    parameters: ['HOST', 'LOWER_PORT', 'UPPER_PORT', 'ACE', 'REMOVE_EMPTY_ACL'],
    invoke(a, ctx) {
      const ace = parseAce(a[3]);
      guarded(() => manager(ctx).removeHostAce(text(a[0]), port(a[1]), port(a[2]), ace.principal, ace.privileges, ace.granted));
      return null;
    },
  },
];

export class DbmsNetworkAclAdmin {
  static register(): void {
    for (const r of ROUTINES) builtinPackageRegistry.register(r);
  }
}
