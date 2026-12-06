import { oracleChar, oracleClob, oracleDate, oracleNumber, oracleVarchar2, parseOracleType, type ColumnDataType } from '../../engine/catalog/DataType';
import type { Expression, FunctionCallExpr, IdentifierExpr, LiteralExpr, SelectStatement } from '../../engine/parser/ASTNode';
import { dateFormatLength } from '../functions/dateFormatModel';
import { numberFormatLength } from '../functions/numberFormatModel';

export interface ExpressionTypeScope {
  columnType(identifier: IdentifierExpr): ColumnDataType | undefined;
  subqueryType(query: SelectStatement): ColumnDataType | undefined;
  constantValue(expr: Expression): { readonly value: unknown } | undefined;
  readonly dateFormat: string;
  readonly timestampFormat: string;
  readonly timestampTzFormat: string;
  readonly bytesPerCharacter: number;
}

export type CommonTypeRule = 'case' | 'coalesce' | 'nvl';

const MAX_VARCHAR2_BYTES = 4000;
const MAX_CHAR_BYTES = 2000;
const NUMBER_TEXT_BYTES = 40;
const USER_NAME_BYTES = 128;
const SYS_CONTEXT_BYTES = 256;
const SOUNDEX_BYTES = 4;
const SYS_GUID_BYTES = 16;
const COMPUTED_CLOB_BYTES = 32765;
const ROWID_TEXT_BYTES = 18;
const INTERVAL_YEAR_TO_MONTH_TEXT_BYTES = 7;
const INTERVAL_DAY_TO_SECOND_TEXT_BYTES = 20;

const MULTIBYTE_CHARACTER_SETS: Readonly<Record<string, number>> = { AL32UTF8: 4, UTF8: 3, AL16UTF16: 2, ZHS16GBK: 2, JA16SJIS: 2, KO16MSWIN949: 2 };

export function maximumBytesPerCharacter(characterSet: string): number {
  return MULTIBYTE_CHARACTER_SETS[characterSet.toUpperCase()] ?? 1;
}

const encoder = new TextEncoder();

const AGGREGATE_FUNCTIONS: ReadonlySet<string> = new Set(['COUNT', 'SUM', 'AVG', 'MIN', 'MAX', 'LISTAGG', 'STDDEV', 'VARIANCE', 'MEDIAN', 'ANY_VALUE']);

const CONTEXT_FUNCTIONS: ReadonlySet<string> = new Set(['SYSDATE', 'SYSTIMESTAMP', 'CURRENT_DATE', 'CURRENT_TIMESTAMP', 'LOCALTIMESTAMP', 'USER', 'UID', 'SYS_CONTEXT', 'USERENV', 'SYS_GUID', 'DBTIMEZONE', 'SESSIONTIMEZONE']);

const NUMBER_RESULT_FUNCTIONS: ReadonlySet<string> = new Set([
  'COUNT', 'STDDEV', 'VARIANCE', 'MEDIAN', 'ROW_NUMBER', 'RANK', 'DENSE_RANK', 'NTILE', 'PERCENT_RANK', 'CUME_DIST', 'RATIO_TO_REPORT',
  'LENGTH', 'LENGTHB', 'INSTR', 'INSTRB', 'ASCII', 'TO_NUMBER', 'MONTHS_BETWEEN', 'EXTRACT', 'VSIZE', 'ORA_HASH', 'BITAND', 'WIDTH_BUCKET',
  'REMAINDER', 'LOG', 'SIN', 'COS', 'TAN', 'ASIN', 'ACOS', 'ATAN', 'ATAN2', 'SINH', 'COSH', 'TANH', 'REGEXP_COUNT', 'REGEXP_INSTR',
]);

const OPERAND_TYPED_NUMBER_FUNCTIONS: ReadonlySet<string> = new Set(['SUM', 'AVG', 'ABS', 'CEIL', 'FLOOR', 'SQRT', 'EXP', 'LN', 'SIGN', 'MOD', 'POWER', 'NANVL']);

const ARGUMENT_TYPED_FUNCTIONS: ReadonlySet<string> = new Set(['MIN', 'MAX', 'LAG', 'LEAD', 'FIRST_VALUE', 'LAST_VALUE', 'NTH_VALUE', 'ANY_VALUE']);

const DATE_RESULT_FUNCTIONS: ReadonlySet<string> = new Set(['ADD_MONTHS', 'LAST_DAY', 'NEXT_DAY', 'NEW_TIME', 'TO_DATE']);

const CASE_FUNCTIONS: ReadonlySet<string> = new Set(['UPPER', 'LOWER']);

const LINGUISTIC_CASE_FUNCTIONS: ReadonlySet<string> = new Set(['NLS_UPPER', 'NLS_LOWER', 'NLS_INITCAP']);

const CHARACTER_TYPES: ReadonlySet<string> = new Set(['VARCHAR2', 'CHAR', 'NVARCHAR2', 'NCHAR']);

function isCharacter(type: ColumnDataType): boolean {
  return CHARACTER_TYPES.has(type.name.toUpperCase());
}

function isNumeric(type: ColumnDataType): boolean {
  return type.baseType === 'NUMERIC' || type.baseType === 'INTEGER' || type.baseType === 'DECIMAL' || type.baseType === 'FLOAT' || type.baseType === 'DOUBLE';
}

function isNullType(type: ColumnDataType): boolean {
  return type.name === 'VARCHAR2' && type.precision === 0;
}

function isTemporal(type: ColumnDataType): boolean {
  return type.baseType === 'DATE' || type.baseType === 'TIMESTAMP';
}

function isInterval(type: ColumnDataType): boolean {
  return type.name.toUpperCase().startsWith('INTERVAL');
}

function sameType(a: ColumnDataType, b: ColumnDataType): boolean {
  return a.name === b.name && a.precision === b.precision && a.scale === b.scale;
}

function varchar2(bytes: number): ColumnDataType {
  return oracleVarchar2(Math.min(MAX_VARCHAR2_BYTES, Math.max(0, bytes)));
}

function numericResult(types: readonly ColumnDataType[]): ColumnDataType {
  if (types.some(type => type.name === 'BINARY_DOUBLE')) return parseOracleType('BINARY_DOUBLE');
  if (types.some(type => type.name === 'BINARY_FLOAT')) return parseOracleType('BINARY_FLOAT');
  return oracleNumber();
}

function literalText(expr: Expression | undefined): string | undefined {
  return expr?.type === 'Literal' && expr.dataType === 'string' && typeof expr.value === 'string' ? expr.value : undefined;
}

function literalNumber(expr: Expression | undefined): number | undefined {
  if (expr?.type === 'Literal' && expr.dataType === 'number') return Number(expr.value);
  if (expr?.type === 'UnaryExpr' && expr.operator === '-' && expr.operand.type === 'Literal' && expr.operand.dataType === 'number') return -Number(expr.operand.value);
  return undefined;
}

function isConstant(expr: Expression): boolean {
  switch (expr.type) {
    case 'Literal': return true;
    case 'ParenExpr': return isConstant(expr.expr);
    case 'UnaryExpr': return (expr.operator === '-' || expr.operator === '+') && isConstant(expr.operand);
    case 'BinaryExpr': return isConstant(expr.left) && isConstant(expr.right);
    case 'FunctionCall': {
      const name = expr.name.toUpperCase();
      return expr.schema === undefined && expr.over === undefined && expr.withinGroup === undefined
        && !AGGREGATE_FUNCTIONS.has(name) && !CONTEXT_FUNCTIONS.has(name) && expr.args.every(isConstant);
    }
    default: return false;
  }
}

export function commonType(types: readonly ColumnDataType[], rule: CommonTypeRule = 'case'): ColumnDataType {
  const valued = types.filter(type => !isNullType(type));
  const leading = valued[0];
  if (leading === undefined) return oracleVarchar2(0);
  if (rule === 'case' && valued.every(type => sameType(type, leading))) return leading;
  if (isCharacter(leading)) {
    const bytes = Math.max(...valued.map(type => type.precision ?? MAX_VARCHAR2_BYTES));
    const fixed = rule !== 'nvl' && valued.every(type => type.name === 'CHAR' && type.precision === leading.precision);
    return fixed ? oracleChar(bytes) : varchar2(bytes);
  }
  if (isNumeric(leading)) return numericResult(valued);
  return leading;
}

class ExpressionTyper {
  constructor(private readonly scope: ExpressionTypeScope) {}

  typeOf(expr: Expression): ColumnDataType {
    const type = this.ruleType(expr);
    if (!isCharacter(type) || expr.type === 'Literal' || expr.type === 'CastExpr' || !isConstant(expr)) return type;
    const folded = this.scope.constantValue(expr);
    if (folded === undefined) return type;
    const bytes = folded.value === null || folded.value === undefined ? 0 : encoder.encode(String(folded.value)).length;
    return type.name === 'CHAR' ? oracleChar(bytes) : varchar2(bytes);
  }

  private ruleType(expr: Expression): ColumnDataType {
    switch (expr.type) {
      case 'Literal':
        return this.literalType(expr);
      case 'ParenExpr':
        return this.typeOf(expr.expr);
      case 'Identifier':
        return this.identifierType(expr);
      case 'UnaryExpr':
        return expr.operator === '-' || expr.operator === '+' ? numericResult([this.typeOf(expr.operand)]) : parseOracleType('BOOLEAN');
      case 'BinaryExpr':
        return this.binaryType(expr.operator, this.typeOf(expr.left), this.typeOf(expr.right));
      case 'CaseExpr':
        return commonType([...expr.whenClauses.map(clause => clause.then), ...(expr.elseClause ? [expr.elseClause] : [])].map(result => this.typeOf(result)), 'case');
      case 'CastExpr':
        return parseOracleType(expr.targetType.name, expr.targetType.precision, expr.targetType.scale);
      case 'SubqueryExpr':
        return this.scope.subqueryType(expr.query) ?? varchar2(MAX_VARCHAR2_BYTES);
      case 'FunctionCall':
        return this.functionType(expr);
      case 'SequenceExpr':
        return oracleNumber();
      case 'BetweenExpr':
      case 'InExpr':
      case 'LikeExpr':
      case 'IsNullExpr':
        return parseOracleType('BOOLEAN');
      default:
        return varchar2(MAX_VARCHAR2_BYTES);
    }
  }

  private literalType(expr: LiteralExpr): ColumnDataType {
    switch (expr.dataType) {
      case 'number': return oracleNumber();
      case 'string': return oracleChar(encoder.encode(String(expr.value)).length);
      case 'null': return oracleVarchar2(0);
      case 'boolean': return parseOracleType('BOOLEAN');
      case 'date': return oracleDate();
      case 'timestamp': return parseOracleType(/[+-]\d\d:\d\d$|\bUTC\b/.test(String(expr.value)) ? 'TIMESTAMP WITH TIME ZONE' : 'TIMESTAMP', 9);
      case 'interval': return parseOracleType(/\b(YEAR|MONTH)\b/i.test(String(expr.value)) ? 'INTERVAL YEAR TO MONTH' : 'INTERVAL DAY TO SECOND');
      default: return varchar2(MAX_VARCHAR2_BYTES);
    }
  }

  private identifierType(expr: IdentifierExpr): ColumnDataType {
    const declared = this.scope.columnType(expr);
    if (declared) return declared;
    if (expr.table) return varchar2(MAX_VARCHAR2_BYTES);
    switch (expr.name.toUpperCase()) {
      case 'SYSDATE':
      case 'CURRENT_DATE':
        return oracleDate();
      case 'SYSTIMESTAMP':
      case 'CURRENT_TIMESTAMP':
        return parseOracleType('TIMESTAMP WITH TIME ZONE', 6);
      case 'LOCALTIMESTAMP':
        return parseOracleType('TIMESTAMP', 6);
      case 'USER':
        return varchar2(USER_NAME_BYTES);
      case 'UID':
      case 'ROWNUM':
      case 'LEVEL':
        return oracleNumber();
      case 'ROWID':
        return parseOracleType('ROWID');
      default:
        return varchar2(MAX_VARCHAR2_BYTES);
    }
  }

  private binaryType(operator: string, left: ColumnDataType, right: ColumnDataType): ColumnDataType {
    if (operator === '||') {
      const bytes = this.textBytes(left) + this.textBytes(right);
      return left.name === 'CHAR' && right.name === 'CHAR' ? oracleChar(bytes) : varchar2(bytes);
    }
    if (operator === '+' || operator === '-') {
      if (isTemporal(left) && isTemporal(right) && operator === '-') {
        return left.baseType === 'DATE' && right.baseType === 'DATE' ? oracleNumber(undefined, 0) : { ...parseOracleType('INTERVAL DAY TO SECOND'), name: 'INTERVAL DAY(9) TO SECOND(6)' };
      }
      if (isTemporal(left)) return isInterval(right) ? left : oracleDate();
      if (isTemporal(right) && operator === '+') return isInterval(left) ? right : oracleDate();
      if (isInterval(left) && isInterval(right)) return left;
    }
    if (['+', '-', '*', '/'].includes(operator)) return numericResult([left, right]);
    return parseOracleType('BOOLEAN');
  }

  private functionType(expr: FunctionCallExpr): ColumnDataType {
    const name = expr.name.toUpperCase();
    const args = expr.args;
    const argType = (index: number): ColumnDataType => (args[index] === undefined ? oracleVarchar2(0) : this.typeOf(args[index]));
    if (ARGUMENT_TYPED_FUNCTIONS.has(name)) {
      const type = argType(0);
      return isNumeric(type) ? numericResult([type]) : type;
    }
    if ((name === 'ROUND' || name === 'TRUNC') && args[0] !== undefined) {
      const type = argType(0);
      return isTemporal(type) ? oracleDate() : numericResult([type]);
    }
    if (OPERAND_TYPED_NUMBER_FUNCTIONS.has(name)) return numericResult([argType(0)]);
    if (NUMBER_RESULT_FUNCTIONS.has(name)) return oracleNumber();
    if (DATE_RESULT_FUNCTIONS.has(name)) return oracleDate();
    if (CASE_FUNCTIONS.has(name)) {
      const type = argType(0);
      return isCharacter(type) ? type : varchar2(this.textBytes(type));
    }
    if (LINGUISTIC_CASE_FUNCTIONS.has(name)) {
      const type = argType(0);
      const bytes = this.textBytes(type) * this.scope.bytesPerCharacter;
      return type.name === 'CHAR' ? oracleChar(Math.min(MAX_CHAR_BYTES, bytes)) : varchar2(bytes);
    }
    switch (name) {
      case 'INITCAP':
      case 'TRIM':
      case 'LTRIM':
      case 'RTRIM':
      case 'REVERSE':
        return varchar2(this.textBytes(argType(0)));
      case 'CONCAT':
        return varchar2(args.reduce((total, _arg, index) => total + this.textBytes(argType(index)), 0));
      case 'SUBSTR':
        return varchar2(this.substrCharacters(argType(0), args[1], args[2]) * this.scope.bytesPerCharacter);
      case 'SUBSTRB':
        return varchar2(this.substrCharacters(argType(0), args[1], args[2]));
      case 'LPAD':
      case 'RPAD': {
        const width = literalNumber(args[1]);
        return varchar2(width === undefined ? MAX_VARCHAR2_BYTES : width * this.scope.bytesPerCharacter);
      }
      case 'REPLACE': {
        const search = literalText(args[1]);
        const replacement = args[2] === undefined ? 0 : this.textBytes(argType(2));
        const factor = Math.max(1, Math.ceil(replacement / Math.max(1, search === undefined ? 1 : encoder.encode(search).length)));
        return varchar2(this.textBytes(argType(0)) * factor);
      }
      case 'TRANSLATE':
      case 'REGEXP_SUBSTR':
        return varchar2(this.textBytes(argType(0)) * this.scope.bytesPerCharacter);
      case 'REGEXP_REPLACE':
      case 'DUMP':
      case 'LISTAGG':
        return varchar2(MAX_VARCHAR2_BYTES);
      case 'SOUNDEX':
        return varchar2(SOUNDEX_BYTES);
      case 'CHR':
        return varchar2(1);
      case 'RAWTOHEX':
        return varchar2(2 * (argType(0).precision ?? MAX_VARCHAR2_BYTES / 2));
      case 'HEXTORAW': {
        const text = literalText(args[0]);
        return parseOracleType('RAW', text === undefined ? MAX_VARCHAR2_BYTES / 2 : Math.ceil(text.length / 2));
      }
      case 'SYS_GUID':
        return parseOracleType('RAW', SYS_GUID_BYTES);
      case 'SYS_CONTEXT':
        return varchar2(SYS_CONTEXT_BYTES);
      case 'TO_CLOB':
        return { ...oracleClob(), precision: COMPUTED_CLOB_BYTES };
      case 'GET_DDL':
        return oracleClob();
      case 'TO_CHAR':
        return this.toCharType(argType(0), args[1]);
      case 'NVL':
        return commonType([argType(0), argType(1)], 'nvl');
      case 'NVL2':
        return commonType([argType(1), argType(2)], 'nvl');
      case 'DECODE':
        return commonType(args.slice(1).filter((_arg, index, rest) => index % 2 === 1 || index === rest.length - 1).map(result => this.typeOf(result)), 'nvl');
      case 'GREATEST':
      case 'LEAST':
        return commonType(args.map(arg => this.typeOf(arg)), 'nvl');
      case 'COALESCE':
        return commonType(args.map(arg => this.typeOf(arg)), 'coalesce');
      case 'NULLIF':
        return argType(0);
      case 'TO_TIMESTAMP':
        return parseOracleType('TIMESTAMP', 9);
      case 'TO_TIMESTAMP_TZ':
      case 'FROM_TZ':
        return parseOracleType('TIMESTAMP WITH TIME ZONE', 9);
      case 'TO_BINARY_DOUBLE':
        return parseOracleType('BINARY_DOUBLE');
      case 'TO_BINARY_FLOAT':
        return parseOracleType('BINARY_FLOAT');
      default:
        return varchar2(MAX_VARCHAR2_BYTES);
    }
  }

  private toCharType(source: ColumnDataType, format: Expression | undefined): ColumnDataType {
    const model = literalText(format);
    if (format !== undefined && model === undefined) return varchar2(MAX_VARCHAR2_BYTES);
    if (isCharacter(source)) return varchar2(source.precision ?? MAX_VARCHAR2_BYTES);
    if (isNumeric(source)) return varchar2(model === undefined ? NUMBER_TEXT_BYTES : numberFormatLength(model));
    if (source.baseType === 'DATE') return varchar2(dateFormatLength(model ?? this.scope.dateFormat, this.scope.bytesPerCharacter, 'date'));
    if (source.baseType === 'TIMESTAMP') return varchar2(dateFormatLength(model ?? this.timestampFormatOf(source), this.scope.bytesPerCharacter, 'timestamp'));
    return varchar2(this.textBytes(source));
  }

  private timestampFormatOf(type: ColumnDataType): string {
    return type.name.toUpperCase() === 'TIMESTAMP WITH TIME ZONE' ? this.scope.timestampTzFormat : this.scope.timestampFormat;
  }

  private substrCharacters(source: ColumnDataType, start: Expression | undefined, length: Expression | undefined): number {
    const capacity = this.textBytes(source);
    const from = literalNumber(start);
    const count = literalNumber(length);
    const remaining = from === undefined || from === 0 ? capacity : from > 0 ? Math.max(0, capacity - from + 1) : Math.min(capacity, -from);
    return count === undefined ? remaining : Math.max(0, Math.min(count, remaining));
  }

  private textBytes(type: ColumnDataType): number {
    const name = type.name.toUpperCase();
    if (name.startsWith('INTERVAL YEAR')) return INTERVAL_YEAR_TO_MONTH_TEXT_BYTES;
    if (name.startsWith('INTERVAL DAY')) return INTERVAL_DAY_TO_SECOND_TEXT_BYTES;
    if (isCharacter(type) || type.baseType === 'VARCHAR' || type.baseType === 'CHAR') return type.precision ?? MAX_VARCHAR2_BYTES;
    if (isNumeric(type)) return NUMBER_TEXT_BYTES;
    if (type.baseType === 'DATE') return dateFormatLength(this.scope.dateFormat, this.scope.bytesPerCharacter, 'date');
    if (type.baseType === 'TIMESTAMP') return dateFormatLength(this.timestampFormatOf(type), this.scope.bytesPerCharacter, 'timestamp');
    if (type.baseType === 'RAW') return 2 * (type.precision ?? MAX_VARCHAR2_BYTES / 2);
    if (type.baseType === 'ROWID') return ROWID_TEXT_BYTES;
    return MAX_VARCHAR2_BYTES;
  }
}

export function expressionType(expr: Expression, scope: ExpressionTypeScope): ColumnDataType {
  return new ExpressionTyper(scope).typeOf(expr);
}
