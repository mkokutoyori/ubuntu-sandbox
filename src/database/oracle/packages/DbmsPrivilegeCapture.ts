import { builtinPackageRegistry, type IPackageRoutine, type PackageCallContext } from './PackageRegistry';
import { PrivilegeCaptureError, type PrivilegeCaptureManager, type PrivilegeCaptureType } from '../security/PrivilegeCaptureManager';
import { OracleError } from '../../engine/types/DatabaseError';
import { ORACLE_ERRORS, oracleError, oracleErrorCode } from '../OracleConfig';

function failure(template: string, ...values: (string | number)[]): OracleError {
  const message = oracleError(template, ...values);
  return new OracleError(oracleErrorCode(message), message);
}

function manager(ctx: PackageCallContext): PrivilegeCaptureManager {
  const catalog = ctx.services.catalog;
  if (!catalog) throw new OracleError(6550, 'DBMS_PRIVILEGE_CAPTURE is not available');
  if (ctx.services.evaluateCondition) catalog.privilegeCapture.setConditionEvaluator(ctx.services.evaluateCondition);
  return catalog.privilegeCapture;
}

function translated(error: unknown): never {
  if (!(error instanceof PrivilegeCaptureError)) throw error;
  switch (error.fault) {
    case 'EXISTS': throw failure(ORACLE_ERRORS.ORA_47930, error.captureName);
    case 'MISSING': throw failure(ORACLE_ERRORS.ORA_47931, error.captureName);
    case 'ENABLED': throw failure(ORACLE_ERRORS.ORA_47932, error.captureName);
    case 'ALREADY_ENABLED': throw failure(ORACLE_ERRORS.ORA_47933, error.captureName);
    case 'ALREADY_DISABLED': throw failure(ORACLE_ERRORS.ORA_47936, error.captureName);
    case 'ROLES_MISMATCH': throw failure(ORACLE_ERRORS.ORA_47937);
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

const TYPES: Readonly<Record<string, PrivilegeCaptureType>> = { G_DATABASE: 'DATABASE', G_ROLE: 'ROLE', G_CONTEXT: 'CONTEXT' };

function captureType(value: string | undefined): PrivilegeCaptureType {
  const name = text(value).replace(/^DBMS_PRIVILEGE_CAPTURE\./i, '').toUpperCase();
  const type = TYPES[name];
  if (!type) throw failure(ORACLE_ERRORS.ORA_47951, 'type');
  return type;
}

function roleList(value: string | undefined): string[] {
  const source = value ?? '';
  return [...source.matchAll(/'((?:[^']|'')*)'/g)].map(m => m[1].toUpperCase());
}

const ROUTINES: readonly IPackageRoutine[] = [
  {
    fullName: 'DBMS_PRIVILEGE_CAPTURE.CREATE_CAPTURE',
    parameters: ['NAME', 'DESCRIPTION', 'TYPE', 'ROLES', 'CONDITION'],
    invoke(a, ctx) {
      const captures = manager(ctx);
      const type = captureType(a[2] ?? 'G_DATABASE');
      const roles = roleList(a[3]);
      const condition = isNull(a[4]) ? null : text(a[4]);
      if (type === 'ROLE' && roles.length === 0) throw failure(ORACLE_ERRORS.ORA_47951, 'roles');
      if (type === 'CONTEXT' && condition === null) throw failure(ORACLE_ERRORS.ORA_47951, 'condition');
      for (const role of roles) {
        if (!ctx.services.catalog!.roleExists(role)) throw failure(ORACLE_ERRORS.ORA_01919, role);
      }
      guarded(() => captures.create(text(a[0]), text(a[1]), type, roles, condition));
      return null;
    },
  },
  {
    fullName: 'DBMS_PRIVILEGE_CAPTURE.ENABLE_CAPTURE',
    parameters: ['NAME', 'RUN_NAME'],
    invoke(a, ctx) {
      guarded(() => manager(ctx).enable(text(a[0]), isNull(a[1]) ? null : text(a[1]).toUpperCase()));
      return null;
    },
  },
  {
    fullName: 'DBMS_PRIVILEGE_CAPTURE.DISABLE_CAPTURE',
    parameters: ['NAME'],
    invoke(a, ctx) {
      guarded(() => manager(ctx).disable(text(a[0])));
      return null;
    },
  },
  {
    fullName: 'DBMS_PRIVILEGE_CAPTURE.GENERATE_RESULT',
    parameters: ['NAME', 'RUN_NAME', 'DEPENDENCY'],
    invoke(a, ctx) {
      guarded(() => manager(ctx).generate(text(a[0])));
      return null;
    },
  },
  {
    fullName: 'DBMS_PRIVILEGE_CAPTURE.DROP_CAPTURE',
    parameters: ['NAME'],
    invoke(a, ctx) {
      guarded(() => manager(ctx).drop(text(a[0])));
      return null;
    },
  },
];

export class DbmsPrivilegeCapture {
  static register(): void {
    for (const r of ROUTINES) builtinPackageRegistry.register(r);
  }
}
