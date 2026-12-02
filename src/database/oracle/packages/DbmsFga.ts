import { builtinPackageRegistry, type IPackageRoutine, type PackageCallContext } from './PackageRegistry';
import type { FgaManager } from '../security/audit/fga/FgaManager';
import { OracleError } from '../../engine/types/DatabaseError';

function manager(ctx: PackageCallContext): FgaManager {
  const fga = ctx.services.fga;
  if (!fga) throw new OracleError(6550, 'DBMS_FGA is not available');
  return fga;
}

const blank = (value: string | undefined): string | null => (value === undefined || value.trim() === '' || /^NULL$/i.test(value.trim()) ? null : value);

const flag = (value: string | undefined, fallback: boolean): boolean => (value === undefined || value.trim() === '' ? fallback : /^(TRUE|1)$/i.test(value.trim()));

function schemaOf(ctx: PackageCallContext): string {
  return ctx.session.currentSchema;
}

const ROUTINES: readonly IPackageRoutine[] = [
  {
    fullName: 'DBMS_FGA.ADD_POLICY',
    parameters: ['OBJECT_SCHEMA', 'OBJECT_NAME', 'POLICY_NAME', 'AUDIT_CONDITION', 'AUDIT_COLUMN', 'HANDLER_SCHEMA', 'HANDLER_MODULE', 'ENABLE', 'STATEMENT_TYPES', 'AUDIT_TRAIL', 'AUDIT_COLUMN_OPTS', 'POLICY_OWNER'],
    invoke(a, ctx) {
      manager(ctx).add({
        currentSchema: schemaOf(ctx), objectSchema: blank(a[0]), objectName: a[1] ?? '', policyName: a[2] ?? '',
        auditCondition: blank(a[3]), auditColumn: blank(a[4]), handlerSchema: blank(a[5]), handlerModule: blank(a[6]),
        enable: flag(a[7], true), statementTypes: blank(a[8]), auditTrail: blank(a[9]), auditColumnOpts: blank(a[10]),
        policyOwner: blank(a[11]),
      });
      return null;
    },
  },
  {
    fullName: 'DBMS_FGA.DROP_POLICY',
    parameters: ['OBJECT_SCHEMA', 'OBJECT_NAME', 'POLICY_NAME'],
    invoke(a, ctx) { manager(ctx).drop(schemaOf(ctx), blank(a[0]), a[1] ?? '', a[2] ?? ''); return null; },
  },
  {
    fullName: 'DBMS_FGA.ENABLE_POLICY',
    parameters: ['OBJECT_SCHEMA', 'OBJECT_NAME', 'POLICY_NAME', 'ENABLE'],
    invoke(a, ctx) { manager(ctx).enable(schemaOf(ctx), blank(a[0]), a[1] ?? '', a[2] ?? '', flag(a[3], true)); return null; },
  },
  {
    fullName: 'DBMS_FGA.DISABLE_POLICY',
    parameters: ['OBJECT_SCHEMA', 'OBJECT_NAME', 'POLICY_NAME'],
    invoke(a, ctx) { manager(ctx).enable(schemaOf(ctx), blank(a[0]), a[1] ?? '', a[2] ?? '', false); return null; },
  },
];

export class DbmsFga {
  static register(): void {
    for (const r of ROUTINES) builtinPackageRegistry.register(r);
  }
}
