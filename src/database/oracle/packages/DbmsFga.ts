import { withinPackage } from './packageFailure';
import { nullableArgument } from './packageArguments';
import { builtinPackageRegistry, type IPackageRoutine, type PackageCallContext } from './PackageRegistry';
import type { FgaManager } from '../security/audit/fga/FgaManager';
import { OracleError } from '../../engine/types/DatabaseError';

function manager(ctx: PackageCallContext): FgaManager {
  const fga = ctx.services.fga;
  if (!fga) throw new OracleError(6550, 'DBMS_FGA is not available');
  return fga;
}

const blank = nullableArgument;

const flag = (value: string | undefined, fallback: boolean): boolean => (value === undefined || value.trim() === '' ? fallback : /^(TRUE|1)$/i.test(value.trim()));

function schemaOf(ctx: PackageCallContext): string {
  return ctx.session.currentSchema;
}

const ADD_POLICY_LINE = 20;
const DROP_POLICY_LINE = 60;
const ENABLE_POLICY_LINE = 82;
const DISABLE_POLICY_LINE = 108;

function raisedAt(lines: readonly number[], run: () => void): null {
  try {
    run();
    return null;
  } catch (error: unknown) {
    if (!(error instanceof OracleError)) throw error;
    const text = error.message.replace(/^ORA-\d+:\s*/, '');
    throw new OracleError(Number(error.code.replace('ORA-', '')), [text, ...lines.map(line => withinPackage('DBMS_FGA', line))].join('\n'));
  }
}

const ROUTINES: readonly IPackageRoutine[] = [
  {
    fullName: 'DBMS_FGA.ADD_POLICY',
    parameters: ['OBJECT_SCHEMA', 'OBJECT_NAME', 'POLICY_NAME', 'AUDIT_CONDITION', 'AUDIT_COLUMN', 'HANDLER_SCHEMA', 'HANDLER_MODULE', 'ENABLE', 'STATEMENT_TYPES', 'AUDIT_TRAIL', 'AUDIT_COLUMN_OPTS', 'POLICY_OWNER'],
    invoke(a, ctx) {
      return raisedAt([ADD_POLICY_LINE], () => manager(ctx).add({
        currentSchema: schemaOf(ctx), objectSchema: blank(a[0]), objectName: a[1] ?? '', policyName: a[2] ?? '',
        auditCondition: blank(a[3]), auditColumn: blank(a[4]), handlerSchema: blank(a[5]), handlerModule: blank(a[6]),
        enable: flag(a[7], true), statementTypes: blank(a[8]), auditTrail: blank(a[9]), auditColumnOpts: blank(a[10]),
        policyOwner: blank(a[11]),
      }));
    },
  },
  {
    fullName: 'DBMS_FGA.DROP_POLICY',
    parameters: ['OBJECT_SCHEMA', 'OBJECT_NAME', 'POLICY_NAME'],
    invoke(a, ctx) { return raisedAt([DROP_POLICY_LINE], () => manager(ctx).drop(schemaOf(ctx), blank(a[0]), a[1] ?? '', a[2] ?? '')); },
  },
  {
    fullName: 'DBMS_FGA.ENABLE_POLICY',
    parameters: ['OBJECT_SCHEMA', 'OBJECT_NAME', 'POLICY_NAME', 'ENABLE'],
    invoke(a, ctx) { return raisedAt([ENABLE_POLICY_LINE], () => manager(ctx).enable(schemaOf(ctx), blank(a[0]), a[1] ?? '', a[2] ?? '', flag(a[3], true))); },
  },
  {
    fullName: 'DBMS_FGA.DISABLE_POLICY',
    parameters: ['OBJECT_SCHEMA', 'OBJECT_NAME', 'POLICY_NAME'],
    invoke(a, ctx) { return raisedAt([ENABLE_POLICY_LINE, DISABLE_POLICY_LINE], () => manager(ctx).enable(schemaOf(ctx), blank(a[0]), a[1] ?? '', a[2] ?? '', false)); },
  },
];

export class DbmsFga {
  static register(): void {
    for (const r of ROUTINES) builtinPackageRegistry.register(r);
  }
}
