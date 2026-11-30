import { builtinPackageRegistry, type IPackageRoutine, type PackageCallContext } from './PackageRegistry';
import type { DataRedactionManager, RedactionFunctionType } from '../security/DataRedactionManager';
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

const blank = (value: string | undefined): string | undefined => (value === undefined || value.trim() === '' || /^NULL$/i.test(value.trim()) ? undefined : value.trim());

const flag = (value: string | undefined, fallback: boolean): boolean => (value === undefined || value.trim() === '' ? fallback : /^(TRUE|1)$/i.test(value.trim()));

const constant = (value: string | undefined): string | undefined => blank(value)?.replace(/^DBMS_REDACT\./i, '').toUpperCase();

const REGEXP_CONSTANTS: Readonly<Record<string, string>> = {
  RE_PATTERN_ANY_DIGIT: '\\d',
  RE_REDACT_WITH_SINGLE_X: 'X',
  RE_REDACT_WITH_SINGLE_1: '1',
};

const regexpValue = (value: string | undefined): string | undefined => {
  const text = blank(value);
  const name = text?.replace(/^DBMS_REDACT\./i, '').toUpperCase();
  return name !== undefined && name in REGEXP_CONSTANTS ? REGEXP_CONSTANTS[name] : text;
};

const FUNCTION_TYPES: ReadonlySet<string> = new Set(['FULL', 'PARTIAL', 'RANDOM', 'REGEXP', 'NONE', 'NULLIFY']);

function functionType(value: string | undefined): RedactionFunctionType {
  const name = constant(value) ?? 'FULL';
  if (!FUNCTION_TYPES.has(name)) throw new OracleError(28104, 'input value for function_type is not valid');
  return name as RedactionFunctionType;
}

function numeric(value: string | undefined): number | undefined {
  const text = blank(value);
  return text === undefined ? undefined : Number(text);
}

function columnOf(ctx: PackageCallContext, schema: string, table: string, column: string): void {
  const meta = ctx.services.storage?.getTableMeta(schema, table);
  if (!meta) throw new OracleError(942, 'table or view does not exist');
  if (!meta.columns.some(c => c.name.toUpperCase() === column.toUpperCase())) throw new OracleError(904, `"${column.toUpperCase()}": invalid identifier`);
}

function schemaOf(args: string[], ctx: PackageCallContext): string {
  return (blank(args[0]) ?? ctx.session.currentSchema).toUpperCase();
}

function columnSpec(schema: string, table: string, column: string, type: RedactionFunctionType, a: string[], offset: number) {
  return {
    objectOwner: schema, objectName: table, columnName: column, functionType: type,
    functionParameters: blank(a[offset]), regexpPattern: regexpValue(a[offset + 1]), regexpReplaceString: regexpValue(a[offset + 2]),
    regexpPosition: numeric(a[offset + 3]), regexpOccurrence: numeric(a[offset + 4]), regexpMatchParameter: blank(a[offset + 5]),
  };
}

const ROUTINES: readonly IPackageRoutine[] = [
  {
    fullName: 'DBMS_REDACT.ADD_POLICY',
    parameters: ['OBJECT_SCHEMA', 'OBJECT_NAME', 'POLICY_NAME', 'POLICY_DESCRIPTION', 'COLUMN_NAME', 'COLUMN_DESCRIPTION', 'FUNCTION_TYPE', 'FUNCTION_PARAMETERS', 'EXPRESSION', 'ENABLE', 'REGEXP_PATTERN', 'REGEXP_REPLACE_STRING', 'REGEXP_POSITION', 'REGEXP_OCCURRENCE', 'REGEXP_MATCH_PARAMETER'],
    invoke(a, ctx) {
      const redaction = manager(ctx);
      const schema = schemaOf(a, ctx);
      const table = (blank(a[1]) ?? '').toUpperCase();
      const column = blank(a[4]);
      if (column !== undefined) columnOf(ctx, schema, table, column);
      else if (!ctx.services.storage?.getTableMeta(schema, table)) throw new OracleError(942, 'table or view does not exist');
      if (redaction.findPolicy(schema, table)) throw failure(ORACLE_ERRORS.ORA_28069);
      redaction.addPolicy({ objectOwner: schema, objectName: table, policyName: blank(a[2]) ?? '', expression: blank(a[8]) ?? '', policyDescription: blank(a[3]) });
      if (column !== undefined) redaction.addColumn({ ...columnSpec(schema, table, column, functionType(a[6]), a, 7), regexpPattern: regexpValue(a[10]), regexpReplaceString: regexpValue(a[11]), regexpPosition: numeric(a[12]), regexpOccurrence: numeric(a[13]), regexpMatchParameter: blank(a[14]), columnDescription: blank(a[5]) });
      if (!flag(a[9], true)) redaction.enablePolicy(schema, table, false);
      return null;
    },
  },
  {
    fullName: 'DBMS_REDACT.ALTER_POLICY',
    parameters: ['OBJECT_SCHEMA', 'OBJECT_NAME', 'POLICY_NAME', 'ACTION', 'COLUMN_NAME', 'FUNCTION_TYPE', 'FUNCTION_PARAMETERS', 'EXPRESSION', 'REGEXP_PATTERN', 'REGEXP_REPLACE_STRING', 'REGEXP_POSITION', 'REGEXP_OCCURRENCE', 'REGEXP_MATCH_PARAMETER', 'POLICY_DESCRIPTION', 'COLUMN_DESCRIPTION'],
    invoke(a, ctx) {
      const redaction = manager(ctx);
      const schema = schemaOf(a, ctx);
      const table = (blank(a[1]) ?? '').toUpperCase();
      const policy = redaction.findPolicy(schema, table);
      if (!policy) throw failure(ORACLE_ERRORS.ORA_28068, table);
      const action = constant(a[3]) ?? '';
      const column = blank(a[4])?.toUpperCase();
      switch (action) {
        case 'ADD_COLUMN': {
          if (column === undefined) throw new OracleError(904, '"": invalid identifier');
          columnOf(ctx, schema, table, column);
          if (redaction.findColumn(schema, table, column)) throw failure(ORACLE_ERRORS.ORA_28060);
          redaction.addColumn({ ...columnSpec(schema, table, column, functionType(a[5]), a, 6), regexpPattern: regexpValue(a[8]), regexpReplaceString: regexpValue(a[9]), regexpPosition: numeric(a[10]), regexpOccurrence: numeric(a[11]), regexpMatchParameter: blank(a[12]), columnDescription: blank(a[14]) });
          break;
        }
        case 'MODIFY_COLUMN': {
          const existing = column === undefined ? undefined : redaction.findColumn(schema, table, column);
          if (!existing) throw failure(ORACLE_ERRORS.ORA_28070, column ?? '');
          const given = blank(a[5]);
          if (given !== undefined) existing.functionType = functionType(given);
          existing.functionParameters = blank(a[6]) ?? existing.functionParameters;
          existing.regexpPattern = regexpValue(a[8]) ?? existing.regexpPattern;
          existing.regexpReplaceString = regexpValue(a[9]) ?? existing.regexpReplaceString;
          break;
        }
        case 'DROP_COLUMN': {
          if (column === undefined || !redaction.findColumn(schema, table, column)) throw failure(ORACLE_ERRORS.ORA_28070, column ?? '');
          redaction.dropColumn(schema, table, column);
          break;
        }
        case 'MODIFY_EXPRESSION':
          policy.expression = blank(a[7]) ?? policy.expression;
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
          throw new OracleError(28104, 'input value for action is not valid');
      }
      return null;
    },
  },
  {
    fullName: 'DBMS_REDACT.DROP_POLICY',
    parameters: ['OBJECT_SCHEMA', 'OBJECT_NAME', 'POLICY_NAME'],
    invoke(a, ctx) {
      const table = (blank(a[1]) ?? '').toUpperCase();
      if (!manager(ctx).dropPolicy(schemaOf(a, ctx), table)) throw failure(ORACLE_ERRORS.ORA_28068, table);
      return null;
    },
  },
  {
    fullName: 'DBMS_REDACT.ENABLE_POLICY',
    parameters: ['OBJECT_SCHEMA', 'OBJECT_NAME', 'POLICY_NAME'],
    invoke(a, ctx) {
      const table = (blank(a[1]) ?? '').toUpperCase();
      if (!manager(ctx).enablePolicy(schemaOf(a, ctx), table, true)) throw failure(ORACLE_ERRORS.ORA_28068, table);
      return null;
    },
  },
  {
    fullName: 'DBMS_REDACT.DISABLE_POLICY',
    parameters: ['OBJECT_SCHEMA', 'OBJECT_NAME', 'POLICY_NAME'],
    invoke(a, ctx) {
      const table = (blank(a[1]) ?? '').toUpperCase();
      if (!manager(ctx).enablePolicy(schemaOf(a, ctx), table, false)) throw failure(ORACLE_ERRORS.ORA_28068, table);
      return null;
    },
  },
];

export class DbmsRedact {
  static register(): void {
    for (const r of ROUTINES) builtinPackageRegistry.register(r);
  }
}
