import { packageFailure, withinPackage } from './packageFailure';
import { nullableArgument } from './packageArguments';
import { builtinPackageRegistry, type IPackageRoutine, type PackageCallContext } from './PackageRegistry';
import type { OracleCatalog } from '../OracleCatalog';
import { OracleError } from '../../engine/types/DatabaseError';
import { ORACLE_ERRORS, oracleError, oracleErrorCode } from '../OracleConfig';

function failure(template: string, ...values: (string | number)[]): OracleError {
  const message = oracleError(template, ...values);
  return new OracleError(oracleErrorCode(message), message);
}

function catalogOf(ctx: PackageCallContext): OracleCatalog {
  const catalog = ctx.services.catalog;
  if (!catalog) throw new OracleError(6550, 'DBMS_RLS is not available');
  return catalog;
}

const blank = (value: string | undefined): string => nullableArgument(value)?.trim() ?? '';

const flag = (value: string | undefined, fallback: boolean): boolean => (value === undefined || value.trim() === '' ? fallback : /^(TRUE|1)$/i.test(value.trim()));

const ALL_ROWS_VALUES: ReadonlySet<string> = new Set(['ALL_ROWS', '1']);

const typeList = (value: string | undefined): string => blank(value).replace(/DBMS_RLS\./gi, '').replace(/\s*\+\s*/g, ',');

function objectExists(ctx: PackageCallContext, schema: string, name: string): boolean {
  const storage = ctx.services.storage;
  return !!(storage?.getTableMeta(schema, name) || storage?.getViewMeta?.(schema, name));
}

function target(args: string[], ctx: PackageCallContext): { schema: string; name: string } {
  return { schema: (blank(args[0]) || ctx.session.currentSchema).toUpperCase(), name: blank(args[1]).toUpperCase() };
}

function add(args: string[], ctx: PackageCallContext, grouped: boolean): void {
  const catalog = catalogOf(ctx);
  const { schema, name } = target(args, ctx);
  if (!objectExists(ctx, schema, name)) throw failure(ORACLE_ERRORS.ORA_00942);
  const offset = grouped ? 1 : 0;
  const policyGroup = grouped ? blank(args[2]) : '';
  const policyName = blank(args[2 + offset]).toUpperCase();
  if (catalog.getRlsPolicies().some(p => p.objectOwner === schema && p.objectName === name && p.policyName === policyName && p.policyGroup === (policyGroup || 'SYS_DEFAULT').toUpperCase())) {
    throw failure(ORACLE_ERRORS.ORA_28101);
  }
  const statementTypes = typeList(args[5 + offset]);
  const secRelevantCols = blank(args[11 + offset]);
  const option = blank(args[12 + offset]).replace(/^DBMS_RLS\./i, '').toUpperCase();
  if (option !== '' && !(ALL_ROWS_VALUES.has(option) && secRelevantCols !== '' && statementTypes.toUpperCase() === 'SELECT')) throw packageFailure(oracleError(ORACLE_ERRORS.ORA_28104, 'sec_relevant_cols_opt'), withinPackage('DBMS_RLS_INT', 23), withinPackage('DBMS_RLS', 54));
  catalog.addRlsPolicy({
    objectSchema: schema, objectName: name, policyName, policyGroup,
    functionSchema: blank(args[3 + offset]) || ctx.session.currentSchema, policyFunction: blank(args[4 + offset]),
    statementTypes, updateCheck: flag(args[6 + offset], false),
    policyType: blank(args[9 + offset]).replace(/DBMS_RLS\./i, '') || (flag(args[8 + offset], false) ? 'STATIC' : 'DYNAMIC'),
    secRelevantCols, secRelevantColsAllRows: option !== '',
  });
  if (!flag(args[7 + offset], true)) catalog.enableRlsPolicy(schema, name, policyName, false);
}

const ROUTINES: readonly IPackageRoutine[] = [
  {
    fullName: 'DBMS_RLS.ADD_POLICY',
    parameters: ['OBJECT_SCHEMA', 'OBJECT_NAME', 'POLICY_NAME', 'FUNCTION_SCHEMA', 'POLICY_FUNCTION', 'STATEMENT_TYPES', 'UPDATE_CHECK', 'ENABLE', 'STATIC_POLICY', 'POLICY_TYPE', 'LONG_PREDICATE', 'SEC_RELEVANT_COLS', 'SEC_RELEVANT_COLS_OPT', 'NAMESPACE', 'ATTRIBUTE'],
    invoke(a, ctx) { add(a, ctx, false); return null; },
  },
  {
    fullName: 'DBMS_RLS.ADD_GROUPED_POLICY',
    parameters: ['OBJECT_SCHEMA', 'OBJECT_NAME', 'POLICY_GROUP', 'POLICY_NAME', 'FUNCTION_SCHEMA', 'POLICY_FUNCTION', 'STATEMENT_TYPES', 'UPDATE_CHECK', 'ENABLE', 'STATIC_POLICY', 'POLICY_TYPE', 'LONG_PREDICATE', 'SEC_RELEVANT_COLS', 'SEC_RELEVANT_COLS_OPT', 'NAMESPACE', 'ATTRIBUTE'],
    invoke(a, ctx) { add(a, ctx, true); return null; },
  },
  {
    fullName: 'DBMS_RLS.ENABLE_POLICY',
    parameters: ['OBJECT_SCHEMA', 'OBJECT_NAME', 'POLICY_NAME', 'ENABLE'],
    invoke(a, ctx) {
      const { schema, name } = target(a, ctx);
      if (!catalogOf(ctx).enableRlsPolicy(schema, name, blank(a[2]), flag(a[3], true))) throw failure(ORACLE_ERRORS.ORA_28102);
      return null;
    },
  },
  {
    fullName: 'DBMS_RLS.DROP_POLICY',
    parameters: ['OBJECT_SCHEMA', 'OBJECT_NAME', 'POLICY_NAME'],
    invoke(a, ctx) {
      const { schema, name } = target(a, ctx);
      if (!objectExists(ctx, schema, name)) throw packageFailure(ORACLE_ERRORS.ORA_00942, withinPackage('DBMS_RLS_INT', 133), withinPackage('DBMS_RLS', 151));
      if (!catalogOf(ctx).dropRlsPolicy(schema, name, blank(a[2]))) throw failure(ORACLE_ERRORS.ORA_28102);
      return null;
    },
  },
  {
    fullName: 'DBMS_RLS.DROP_GROUPED_POLICY',
    parameters: ['OBJECT_SCHEMA', 'OBJECT_NAME', 'POLICY_GROUP', 'POLICY_NAME'],
    invoke(a, ctx) {
      const { schema, name } = target(a, ctx);
      if (!catalogOf(ctx).dropRlsPolicy(schema, name, blank(a[3]))) throw failure(ORACLE_ERRORS.ORA_28102);
      return null;
    },
  },
];

export class DbmsRls {
  static register(): void {
    for (const r of ROUTINES) builtinPackageRegistry.register(r);
  }
}
