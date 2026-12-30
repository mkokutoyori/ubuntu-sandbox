import { nullableArgument } from './packageArguments';
import { builtinPackageRegistry, type IPackageRoutine, type PackageCallContext } from './PackageRegistry';
import type { DataRedactionManager, NamedRedactionExpression, RedactionFunctionType, RedactionPolicy } from '../security/DataRedactionManager';
import { partialParametersFault } from '../security/redactedValue';
import { redactionExpressionFault } from '../security/redactionExpression';
import { packageFailure, withinPackage } from './packageFailure';
import type { ColumnMeta } from '../../engine/storage/BaseStorage';
import { OracleError } from '../../engine/types/DatabaseError';
import { ORACLE_ERRORS, oracleError, oracleErrorCode } from '../OracleConfig';

function failure(template: string, ...values: (string | number)[]): OracleError {
  const message = oracleError(template, ...values);
  return new OracleError(oracleErrorCode(message), message);
}

function manager(ctx: PackageCallContext): DataRedactionManager {
  const redaction = ctx.services.redaction;
  if (!redaction) throw new OracleError(6550, 'DBMS_REDACT is not available');
  return redaction;
}

const blank = (value: string | undefined): string | undefined => nullableArgument(value)?.trim();

const flag = (value: string | undefined, fallback: boolean): boolean => (value === undefined || value.trim() === '' ? fallback : /^(TRUE|1)$/i.test(value.trim()));

const constant = (value: string | undefined): string | undefined => blank(value)?.replace(/^DBMS_REDACT\./i, '').toUpperCase();

const PACKAGE_CONSTANTS: Readonly<Record<string, string>> = {
  REDACT_US_SSN_F5: 'VVVFVVFVVVV,VVV-VV-VVVV,X,1,5',
  REDACT_US_SSN_L4: 'VVVFVVFVVVV,VVV-VV-VVVV,X,6,9',
  REDACT_US_SSN_ENTIRE: 'VVVFVVFVVVV,VVV-VV-VVVV,X,1,9',
  REDACT_NUM_US_SSN_F5: '9,1,5',
  REDACT_NUM_US_SSN_L4: '9,6,9',
  REDACT_NUM_US_SSN_ENTIRE: '9,1,9',
  REDACT_ZIP_CODE: 'VVVVV,VVVVV,X,1,5',
  REDACT_NUM_ZIP_CODE: '9,1,5',
  REDACT_CCN16_F12: 'VVVVFVVVVFVVVVFVVVV,VVVV-VVVV-VVVV-VVVV,*,1,12',
  REDACT_DATE_MILLENNIUM: 'm1d1y2000',
  REDACT_DATE_EPOCH: 'm1d1y1970',
  REDACT_AMEX_CCN_FORMATTED: 'VVVVFVVVVVVFVVVVV,VVVV-VVVVVV-VVVVV,*,1,10',
  REDACT_AMEX_CCN_NUMBER: '0,1,10',
  REDACT_SIN_FORMATTED: 'VVVFVVVFVVV,VVV-VVV-VVV,*,1,6',
  REDACT_SIN_NUMBER: '9,1,6',
  REDACT_SIN_UNFORMATTED: 'VVVVVVVVV,VVVVVVVVV,*,1,6',
  REDACT_CCN_FORMATTED: 'VVVVFVVVVFVVVVFVVVV,VVVV-VVVV-VVVV-VVVV,*,1,12',
  REDACT_CCN_NUMBER: '9,1,12',
  REDACT_NA_PHONE_FORMATTED: 'VVVFVVVFVVVV,VVV-VVV-VVVV,X,1,6',
  REDACT_NA_PHONE_NUMBER: '0,4,10',
  REDACT_NA_PHONE_UNFORMATTED: 'VVVVVVVVVV,VVVVVVVVVV,X,4,10',
  REDACT_UK_NIN_FORMATTED: 'VVFVVFVVFVVFV,VV VV VV VV V,X,3,8',
  REDACT_UK_NIN_UNFORMATTED: 'VVVVVVVVV,VVVVVVVVV,X,3,8',
  RE_PATTERN_US_SSN: '(\\d\\d\\d)-(\\d\\d)-(\\d\\d\\d\\d)',
  RE_PATTERN_CC_L6_T4: '(\\d\\d\\d\\d\\d\\d)(\\d\\d\\d*)(\\d\\d\\d\\d)',
  RE_PATTERN_ANY_DIGIT: '\\d',
  RE_PATTERN_US_PHONE: '(\\(\\d\\d\\d\\)|\\d\\d\\d)-(\\d\\d\\d)-(\\d\\d\\d\\d)',
  RE_PATTERN_EMAIL_ADDRESS: '([A-Za-z0-9._%+-]+)@([A-Za-z0-9.-]+\\.[A-Za-z]{2,4})',
  RE_PATTERN_IP_ADDRESS: '(\\d{1,3}\\.\\d{1,3}\\.\\d{1,3})\\.\\d{1,3}',
  RE_PATTERN_AMEX_CCN: '.*(\\d\\d\\d\\d\\d)$',
  RE_PATTERN_CCN: '.*(\\d\\d\\d\\d)$',
  RE_REDACT_CC_MIDDLE_DIGITS: '\\1XXXXXX\\3',
  RE_REDACT_WITH_SINGLE_X: 'X',
  RE_REDACT_WITH_SINGLE_1: '1',
  RE_REDACT_US_PHONE_L7: '\\1-XXX-XXXX',
  RE_REDACT_EMAIL_NAME: 'xxxx@\\2',
  RE_REDACT_EMAIL_DOMAIN: '\\1@xxxxx.com',
  RE_REDACT_EMAIL_ENTIRE: 'xxxx@xxxxx.com',
  RE_REDACT_IP_L3: '\\1.999',
  RE_REDACT_AMEX_CCN: '**********\\1',
  RE_REDACT_CCN: '************\\1',
  RE_BEGINNING: '1',
  RE_ALL: '0',
  RE_FIRST: '1',
  RE_CASE_SENSITIVE: 'c',
  RE_CASE_INSENSITIVE: 'i',
  RE_MULTIPLE_LINES: 'm',
  RE_NEWLINE_WILDCARD: 'n',
  RE_IGNORE_WHITESPACE: 'x',
};

const parameterValue = (value: string | undefined): string | undefined => {
  const name = constant(value);
  return name !== undefined && name in PACKAGE_CONSTANTS ? PACKAGE_CONSTANTS[name] : blank(value);
};

const FUNCTION_TYPES: Readonly<Record<string, RedactionFunctionType>> = { NONE: 'NONE', FULL: 'FULL', PARTIAL: 'PARTIAL', RANDOM: 'RANDOM', REGEXP: 'REGEXP', NULLIFY: 'NULLIFY', 0: 'NONE', 1: 'FULL', 2: 'PARTIAL', 4: 'RANDOM', 5: 'REGEXP', 6: 'NULLIFY' };

const ACTIONS: Readonly<Record<string, string>> = { 1: 'ADD_COLUMN', 2: 'DROP_COLUMN', 3: 'MODIFY_EXPRESSION', 4: 'MODIFY_COLUMN', 5: 'SET_POLICY_DESCRIPTION', 6: 'SET_COLUMN_DESCRIPTION' };

function functionType(value: string | undefined): RedactionFunctionType {
  const name = constant(value) ?? 'FULL';
  if (!(name in FUNCTION_TYPES)) throw failure(ORACLE_ERRORS.ORA_28064);
  return FUNCTION_TYPES[name];
}

function numeric(value: string | undefined): number | undefined {
  const text = parameterValue(value);
  return text === undefined ? undefined : Number(text);
}

type RedactedColumn = Pick<ColumnMeta, 'name' | 'dataType'>;

function requireRelation(ctx: PackageCallContext, schema: string, relation: string): void {
  const storage = ctx.services.storage;
  if (schema === 'SYS') throw failure(ORACLE_ERRORS.ORA_28103);
  if (!storage?.getTableMeta(schema, relation) && !storage?.getViewMeta(schema, relation)) throw failure(ORACLE_ERRORS.ORA_00942);
}

function columnsOf(ctx: PackageCallContext, schema: string, relation: string): readonly RedactedColumn[] {
  requireRelation(ctx, schema, relation);
  return ctx.services.storage?.getTableMeta(schema, relation)?.columns ?? ctx.services.relationColumns?.(schema, relation) ?? [];
}

function requireColumn(ctx: PackageCallContext, schema: string, table: string, column: string): RedactedColumn {
  const meta = columnsOf(ctx, schema, table).find(candidate => candidate.name.toUpperCase() === column.toUpperCase());
  if (!meta) throw failure(ORACLE_ERRORS.ORA_28066, column.toUpperCase());
  return meta;
}

function requirePolicy(redaction: DataRedactionManager, schema: string, table: string, name: string | undefined): RedactionPolicy {
  const policy = redaction.findPolicy(schema, table);
  if (!policy) throw failure(ORACLE_ERRORS.ORA_28068, table);
  if (policy.policyName !== name) throw failure(ORACLE_ERRORS.ORA_28072);
  return policy;
}

function requireExpression(ctx: PackageCallContext, written: string | undefined): string {
  if (written === undefined) throw failure(ORACLE_ERRORS.ORA_28063);
  const fault = redactionExpressionFault(written, namespace => ctx.services.catalog?.applicationContexts.isTaken(namespace) ?? false);
  if (fault !== null) throw failure(ORACLE_ERRORS.ORA_28086, fault);
  return written;
}

const wrongExpressionName = (name: string): OracleError => failure(ORACLE_ERRORS.ORA_28092, 'POLICY_EXPRESSION_NAME', name);

function requireNamedExpression(redaction: DataRedactionManager, name: string | undefined): NamedRedactionExpression {
  const named = redaction.findExpression(name ?? '');
  if (!named) throw wrongExpressionName(name ?? '');
  return named;
}

function requireParameters(type: RedactionFunctionType, column: RedactedColumn, parameters: string | null | undefined, pattern: string | null | undefined): void {
  if (type === 'REGEXP' && !pattern) throw failure(ORACLE_ERRORS.ORA_28078);
  if (type !== 'PARTIAL') return;
  if (!parameters) throw failure(ORACLE_ERRORS.ORA_28082, 'FUNCTION_PARAMETERS');
  const fault = partialParametersFault(column.dataType, parameters);
  if (fault === 'LENGTHS') throw failure(ORACLE_ERRORS.ORA_28085);
  if (fault !== null) throw failure(ORACLE_ERRORS.ORA_28074, `REDACT_PARTIAL_${fault}`);
}

const within = (outerLine: number, innerLine: number, invoke: IPackageRoutine['invoke']): IPackageRoutine['invoke'] => (args, ctx) => {
  try {
    return invoke(args, ctx);
  } catch (error) {
    if (!(error instanceof OracleError)) throw error;
    throw packageFailure(error.message, withinPackage('DBMS_REDACT_INT', innerLine), withinPackage('DBMS_REDACT', outerLine));
  }
};

function schemaOf(args: string[], ctx: PackageCallContext): string {
  return (blank(args[0]) ?? ctx.session.currentSchema).toUpperCase();
}

function columnSpec(schema: string, table: string, column: string, type: RedactionFunctionType, a: string[], offset: number) {
  return {
    objectOwner: schema, objectName: table, columnName: column, functionType: type,
    functionParameters: parameterValue(a[offset]), regexpPattern: parameterValue(a[offset + 1]), regexpReplaceString: parameterValue(a[offset + 2]),
    regexpPosition: numeric(a[offset + 3]), regexpOccurrence: numeric(a[offset + 4]), regexpMatchParameter: blank(a[offset + 5]),
  };
}

function switching(routine: string, enabled: boolean, alreadySo: string, outerLine: number, innerLine: number): IPackageRoutine {
  return {
    fullName: `DBMS_REDACT.${routine}`,
    parameters: ['OBJECT_SCHEMA', 'OBJECT_NAME', 'POLICY_NAME'],
    invoke: within(outerLine, innerLine, (a, ctx) => {
      const schema = schemaOf(a, ctx);
      const table = (blank(a[1]) ?? '').toUpperCase();
      const policy = requirePolicy(manager(ctx), schema, table, blank(a[2]));
      if (policy.enabled === enabled) throw failure(alreadySo);
      policy.enabled = enabled;
      return null;
    }),
  };
}

const ROUTINES: readonly IPackageRoutine[] = [
  {
    fullName: 'DBMS_REDACT.ADD_POLICY',
    parameters: ['OBJECT_SCHEMA', 'OBJECT_NAME', 'POLICY_NAME', 'POLICY_DESCRIPTION', 'COLUMN_NAME', 'COLUMN_DESCRIPTION', 'FUNCTION_TYPE', 'FUNCTION_PARAMETERS', 'EXPRESSION', 'ENABLE', 'REGEXP_PATTERN', 'REGEXP_REPLACE_STRING', 'REGEXP_POSITION', 'REGEXP_OCCURRENCE', 'REGEXP_MATCH_PARAMETER'],
    invoke: within(21, 3, (a, ctx) => {
      const redaction = manager(ctx);
      const schema = schemaOf(a, ctx);
      const table = (blank(a[1]) ?? '').toUpperCase();
      const column = blank(a[4]);
      requireRelation(ctx, schema, table);
      if (redaction.findPolicy(schema, table)) throw failure(ORACLE_ERRORS.ORA_28069);
      if (column !== undefined) requireParameters(functionType(a[6]), requireColumn(ctx, schema, table, column), parameterValue(a[7]), parameterValue(a[10]));
      redaction.addPolicy({ objectOwner: schema, objectName: table, policyName: blank(a[2]) ?? '', expression: requireExpression(ctx, blank(a[8])), policyDescription: blank(a[3]) });
      if (column !== undefined) redaction.addColumn({ ...columnSpec(schema, table, column, functionType(a[6]), a, 7), regexpPattern: parameterValue(a[10]), regexpReplaceString: parameterValue(a[11]), regexpPosition: numeric(a[12]), regexpOccurrence: numeric(a[13]), regexpMatchParameter: blank(a[14]), columnDescription: blank(a[5]) });
      if (!flag(a[9], true)) redaction.findPolicy(schema, table)!.enabled = false;
      return null;
    }),
  },
  {
    fullName: 'DBMS_REDACT.ALTER_POLICY',
    parameters: ['OBJECT_SCHEMA', 'OBJECT_NAME', 'POLICY_NAME', 'ACTION', 'COLUMN_NAME', 'FUNCTION_TYPE', 'FUNCTION_PARAMETERS', 'EXPRESSION', 'REGEXP_PATTERN', 'REGEXP_REPLACE_STRING', 'REGEXP_POSITION', 'REGEXP_OCCURRENCE', 'REGEXP_MATCH_PARAMETER', 'POLICY_DESCRIPTION', 'COLUMN_DESCRIPTION'],
    invoke: within(102, 78, (a, ctx) => {
      const redaction = manager(ctx);
      const schema = schemaOf(a, ctx);
      const table = (blank(a[1]) ?? '').toUpperCase();
      const policy = requirePolicy(redaction, schema, table, blank(a[2]));
      const requested = constant(a[3]) ?? 'ADD_COLUMN';
      const action = ACTIONS[requested] ?? requested;
      const column = blank(a[4])?.toUpperCase();
      switch (action) {
        case 'ADD_COLUMN': {
          if (column === undefined) throw failure(ORACLE_ERRORS.ORA_28067);
          requireParameters(functionType(a[5]), requireColumn(ctx, schema, table, column), parameterValue(a[6]), parameterValue(a[8]));
          if (redaction.findColumn(schema, table, column)) throw failure(ORACLE_ERRORS.ORA_28060);
          redaction.addColumn({ ...columnSpec(schema, table, column, functionType(a[5]), a, 6), regexpPattern: parameterValue(a[8]), regexpReplaceString: parameterValue(a[9]), regexpPosition: numeric(a[10]), regexpOccurrence: numeric(a[11]), regexpMatchParameter: blank(a[12]), columnDescription: blank(a[14]) });
          break;
        }
        case 'MODIFY_COLUMN': {
          const existing = column === undefined ? undefined : redaction.findColumn(schema, table, column);
          if (!existing) throw failure(ORACLE_ERRORS.ORA_28070, column ?? '');
          const given = blank(a[5]);
          requireParameters(given === undefined ? existing.functionType : functionType(given), requireColumn(ctx, schema, table, existing.columnName), parameterValue(a[6]) ?? existing.functionParameters, parameterValue(a[8]) ?? existing.regexpPattern);
          if (given !== undefined) existing.functionType = functionType(given);
          existing.functionParameters = parameterValue(a[6]) ?? existing.functionParameters;
          existing.regexpPattern = parameterValue(a[8]) ?? existing.regexpPattern;
          existing.regexpReplaceString = parameterValue(a[9]) ?? existing.regexpReplaceString;
          existing.regexpPosition = numeric(a[10]) ?? existing.regexpPosition;
          existing.regexpOccurrence = numeric(a[11]) ?? existing.regexpOccurrence;
          existing.regexpMatchParameter = blank(a[12]) ?? existing.regexpMatchParameter;
          break;
        }
        case 'DROP_COLUMN': {
          if (column === undefined || !redaction.findColumn(schema, table, column)) throw failure(ORACLE_ERRORS.ORA_28070, column ?? '');
          redaction.dropColumn(schema, table, column);
          break;
        }
        case 'MODIFY_EXPRESSION':
          policy.expression = requireExpression(ctx, blank(a[7]));
          break;
        case 'SET_POLICY_DESCRIPTION':
          policy.policyDescription = blank(a[13]) ?? '';
          break;
        case 'SET_COLUMN_DESCRIPTION': {
          const existing = column === undefined ? undefined : redaction.findColumn(schema, table, column);
          if (!existing) throw failure(ORACLE_ERRORS.ORA_28070, column ?? '');
          existing.columnDescription = blank(a[14]) ?? null;
          break;
        }
        default:
          throw failure(ORACLE_ERRORS.ORA_28071);
      }
      return null;
    }),
  },
  {
    fullName: 'DBMS_REDACT.DROP_POLICY',
    parameters: ['OBJECT_SCHEMA', 'OBJECT_NAME', 'POLICY_NAME'],
    invoke: within(68, 57, (a, ctx) => {
      const schema = schemaOf(a, ctx);
      const table = (blank(a[1]) ?? '').toUpperCase();
      requirePolicy(manager(ctx), schema, table, blank(a[2]));
      manager(ctx).dropPolicy(schema, table);
      return null;
    }),
  },
  {
    fullName: 'DBMS_REDACT.CREATE_POLICY_EXPRESSION',
    parameters: ['POLICY_EXPRESSION_NAME', 'EXPRESSION', 'POLICY_EXPRESSION_DESCRIPTION'],
    invoke: within(303, 266, (a, ctx) => {
      const redaction = manager(ctx);
      const name = blank(a[0]) ?? '';
      if (name === '' || redaction.findExpression(name)) throw wrongExpressionName(name);
      redaction.addExpression({ name, expression: requireExpression(ctx, blank(a[1])), description: blank(a[2]) ?? null });
      return null;
    }),
  },
  {
    fullName: 'DBMS_REDACT.UPDATE_POLICY_EXPRESSION',
    parameters: ['POLICY_EXPRESSION_NAME', 'EXPRESSION', 'POLICY_EXPRESSION_DESCRIPTION'],
    invoke: within(319, 287, (a, ctx) => {
      const named = requireNamedExpression(manager(ctx), blank(a[0]));
      named.expression = requireExpression(ctx, blank(a[1]));
      named.description = blank(a[2]) ?? named.description;
      return null;
    }),
  },
  {
    fullName: 'DBMS_REDACT.DROP_POLICY_EXPRESSION',
    parameters: ['POLICY_EXPRESSION_NAME'],
    invoke: within(333, 308, (a, ctx) => {
      const redaction = manager(ctx);
      const { name } = requireNamedExpression(redaction, blank(a[0]));
      if (redaction.isExpressionApplied(name)) throw wrongExpressionName(name);
      redaction.dropExpression(name);
      return null;
    }),
  },
  {
    fullName: 'DBMS_REDACT.APPLY_POLICY_EXPR_TO_COL',
    parameters: ['OBJECT_SCHEMA', 'OBJECT_NAME', 'COLUMN_NAME', 'POLICY_EXPRESSION_NAME'],
    invoke: within(348, 324, (a, ctx) => {
      const redaction = manager(ctx);
      const columnName = (blank(a[2]) ?? '').toUpperCase();
      const column = redaction.findColumn(schemaOf(a, ctx), (blank(a[1]) ?? '').toUpperCase(), columnName);
      if (!column) throw failure(ORACLE_ERRORS.ORA_28070, columnName);
      const name = blank(a[3]);
      column.expressionName = name === undefined ? null : requireNamedExpression(redaction, name).name;
      return null;
    }),
  },
  switching('ENABLE_POLICY', true, ORACLE_ERRORS.ORA_28079, 165, 154),
  switching('DISABLE_POLICY', false, ORACLE_ERRORS.ORA_28080, 149, 133),
];

export class DbmsRedact {
  static register(): void {
    for (const r of ROUTINES) builtinPackageRegistry.register(r);
  }
}
