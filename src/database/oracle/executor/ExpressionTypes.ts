import { INTERVAL_ARITHMETIC_PRECISION } from '../functions/intervalValue';
import { oracleChar, oracleClob, oracleDate, oracleNumber, oracleVarchar2, parseOracleType, type ColumnDataType } from '../../engine/catalog/DataType';
import type { AttributeExpr, CaseExpr, Expression, FunctionCallExpr, IdentifierExpr, LiteralExpr, SelectStatement } from '../../engine/parser/ASTNode';
import { dateFormatLength } from '../functions/dateFormatModel';
import { numberFormatLength } from '../functions/numberFormatModel';
import { AGGREGATED_XML, XML_CALLS, XML_TYPED_CALLS } from '../xml/XmlFunctions';
import { isAggregateFunction } from '../functions/aggregateFunctions';
import { STATISTICAL_AGGREGATES } from '../functions/statisticalAggregates';
import { BINARY_FLOATING_CONSTANTS } from '../functions/binaryFloating';
import { dateTimeKindOf, type DateTimeKind } from '../plsql/DateTimeValue';

export interface ExpressionTypeScope {
  columnType(identifier: IdentifierExpr): ColumnDataType | undefined;
  subqueryType(query: SelectStatement): ColumnDataType | undefined;
  constantValue(expr: Expression): { readonly value: unknown } | undefined;
  attributeType?(attribute: AttributeExpr): ColumnDataType | undefined;
  storedFunctionReturnType?(name: string): string | undefined;
  readonly dateFormat: string;
  readonly timestampFormat: string;
  readonly timestampTzFormat: string;
  readonly bytesPerCharacter: number;
}

export type CommonTypeRule = 'case' | 'decode' | 'coalesce' | 'nvl' | 'union';

interface Operand {
  readonly type: ColumnDataType;
  readonly constant: boolean;
}

const IDENTITY_RULES: ReadonlySet<CommonTypeRule> = new Set(['case', 'union']);
const FIXED_LENGTH_RULES: ReadonlySet<CommonTypeRule> = new Set(['case', 'coalesce', 'union']);
const LEADING_UNIT_RULES: ReadonlySet<CommonTypeRule> = new Set(['case', 'decode']);

export const MAXIMUM_TEXT_BYTES: Readonly<Record<string, number>> = { VARCHAR2: 4000, NVARCHAR2: 4000, CHAR: 2000, NCHAR: 2000 };
const MAX_VARCHAR2_BYTES = MAXIMUM_TEXT_BYTES.VARCHAR2;
const EXTENDED_VARCHAR2_BYTES = 32767;
const CLOB_PRESERVING_FUNCTIONS: ReadonlySet<string> = new Set(['UPPER', 'LOWER', 'INITCAP', 'SUBSTR', 'TRIM', 'LTRIM', 'RTRIM', 'REPLACE', 'REVERSE']);
const MAX_CHAR_BYTES = MAXIMUM_TEXT_BYTES.CHAR;
const NUMBER_TEXT_BYTES = 40;
const USER_NAME_BYTES = 128;
const SYS_CONTEXT_BYTES = 256;
const SOUNDEX_BYTES = 4;
const SYS_GUID_BYTES = 16;
const COMPUTED_CLOB_BYTES = 32765;
const ROWID_TEXT_BYTES = 18;
const INTERVAL_YEAR_TO_MONTH_TEXT_BYTES = 7;
const INTERVAL_DAY_TO_SECOND_TEXT_BYTES = 20;
const NUMTO_INTERVAL_PRECISION = 9;
const TIMESTAMP_DIFFERENCE_LEADING_PRECISION = 9;
const DEFAULT_TIMESTAMP_PRECISION = 6;
const TIMESTAMP_ARITHMETIC_PRECISION = 9;
const TZ_OFFSET_BYTES = 7;
const DBTIMEZONE_BYTES = 6;
const SESSIONTIMEZONE_BYTES = 75;
const SHA1_DIGEST_BYTES = 20;
const DIGEST_BYTES: Readonly<Record<string, number>> = { SHA1: SHA1_DIGEST_BYTES, MD5: 16, SHA256: 32, SHA384: 48, SHA512: 64 };
const USERENV_TEXT_BYTES: Readonly<Record<string, number>> = { LANGUAGE: 52, LANG: 52, TERMINAL: 30, ISDBA: 6, CLIENT_INFO: 64 };
const USERENV_NUMBER_PARAMETERS: ReadonlySet<string> = new Set(['SESSIONID', 'INSTANCE', 'ENTRYID', 'SID']);

export function userenvFunctionAccepts(parameter: string): boolean {
  const upper = parameter.toUpperCase();
  return USERENV_NUMBER_PARAMETERS.has(upper) || upper in USERENV_TEXT_BYTES;
}

export function userenvFunctionReturnsNumber(parameter: string): boolean {
  return USERENV_NUMBER_PARAMETERS.has(parameter.toUpperCase());
}
const UNSIZED_TEXT: ColumnDataType = { name: 'VARCHAR2', baseType: 'VARCHAR', nullable: true };

const MULTIBYTE_CHARACTER_SETS: Readonly<Record<string, number>> = { AL32UTF8: 4, UTF8: 3, AL16UTF16: 2, ZHS16GBK: 2, JA16SJIS: 2, KO16MSWIN949: 2 };

export function maximumBytesPerCharacter(characterSet: string): number {
  return MULTIBYTE_CHARACTER_SETS[characterSet.toUpperCase()] ?? 1;
}

const encoder = new TextEncoder();


const CLOCK_TIMESTAMP_FUNCTIONS: ReadonlySet<string> = new Set(['SYSTIMESTAMP', 'CURRENT_TIMESTAMP', 'LOCALTIMESTAMP']);
const CONTEXT_FUNCTIONS: ReadonlySet<string> = new Set(['SYSDATE', 'SYSTIMESTAMP', 'CURRENT_DATE', 'CURRENT_TIMESTAMP', 'LOCALTIMESTAMP', 'USER', 'UID', 'SYS_CONTEXT', 'USERENV', 'SYS_GUID', 'DBTIMEZONE', 'SESSIONTIMEZONE']);

const NUMBER_RESULT_FUNCTIONS: ReadonlySet<string> = new Set([
  'COUNT', 'STDDEV', 'VARIANCE', 'ROW_NUMBER', 'RANK', 'DENSE_RANK', 'NTILE', 'PERCENT_RANK', 'CUME_DIST', 'RATIO_TO_REPORT',
  'LENGTH', 'LENGTHB', 'INSTR', 'INSTRB', 'ASCII', 'TO_NUMBER', 'MONTHS_BETWEEN', 'EXTRACT', 'VSIZE', 'ORA_HASH', 'BITAND', 'WIDTH_BUCKET',
  'REMAINDER', 'LOG', 'SIN', 'COS', 'TAN', 'ASIN', 'ACOS', 'ATAN', 'ATAN2', 'SINH', 'COSH', 'TANH', 'REGEXP_COUNT', 'REGEXP_INSTR',
  'REGR_COUNT', 'APPROX_COUNT_DISTINCT', 'BIN_TO_NUM', 'LENGTHC', 'TIMESTAMP_TO_SCN',
]);

const OPERAND_TYPED_NUMBER_FUNCTIONS: ReadonlySet<string> = new Set(['SUM', 'AVG', 'ABS', 'CEIL', 'FLOOR', 'SQRT', 'EXP', 'LN', 'SIGN', 'MOD', 'REMAINDER', 'POWER', 'NANVL']);

const ARGUMENT_TYPED_FUNCTIONS: ReadonlySet<string> = new Set(['MIN', 'MAX', 'ANY_VALUE', 'MEDIAN', 'LAG', 'LEAD', 'FIRST_VALUE', 'LAST_VALUE', 'NTH_VALUE', 'STATS_MODE']);

const ORDERED_SET_FUNCTIONS: ReadonlySet<string> = new Set(['PERCENTILE_CONT', 'PERCENTILE_DISC']);

const DATE_RESULT_FUNCTIONS: ReadonlySet<string> = new Set(['ADD_MONTHS', 'LAST_DAY', 'NEXT_DAY', 'NEW_TIME', 'TO_DATE']);

const CASE_FUNCTIONS: ReadonlySet<string> = new Set(['UPPER', 'LOWER']);

const LINGUISTIC_CASE_FUNCTIONS: ReadonlySet<string> = new Set(['NLS_UPPER', 'NLS_LOWER', 'NLS_INITCAP']);

const CHARACTER_TYPES: ReadonlySet<string> = new Set(['VARCHAR2', 'CHAR', 'NVARCHAR2', 'NCHAR']);

function isCharacter(type: ColumnDataType): boolean {
  return CHARACTER_TYPES.has(type.name.toUpperCase());
}

export function isNumeric(type: ColumnDataType): boolean {
  return type.baseType === 'NUMERIC' || type.baseType === 'INTEGER' || type.baseType === 'DECIMAL' || type.baseType === 'FLOAT' || type.baseType === 'DOUBLE';
}

function isNullType(type: ColumnDataType): boolean {
  return type.name === 'VARCHAR2' && type.precision === 0;
}

function fractionalPrecision(type: ColumnDataType): number {
  return type.baseType === 'TIMESTAMP' ? type.precision ?? DEFAULT_TIMESTAMP_PRECISION : 0;
}

export function isTemporal(type: ColumnDataType): boolean {
  return type.baseType === 'DATE' || type.baseType === 'TIMESTAMP';
}

function computedInterval(operand: ColumnDataType): ColumnDataType {
  const { leading, fraction } = INTERVAL_ARITHMETIC_PRECISION;
  return operand.name.toUpperCase().includes('DAY') ? parseOracleType('INTERVAL DAY TO SECOND', leading, fraction) : parseOracleType('INTERVAL YEAR TO MONTH', leading);
}

export function isInterval(type: ColumnDataType): boolean {
  return type.name.toUpperCase().startsWith('INTERVAL');
}

function inCharacters(type: ColumnDataType): boolean {
  return type.charSemantics === true;
}

function sameType(a: ColumnDataType, b: ColumnDataType): boolean {
  return a.name === b.name && a.precision === b.precision && a.scale === b.scale && inCharacters(a) === inCharacters(b);
}

function varchar2(bytes: number): ColumnDataType {
  return oracleVarchar2(Math.min(MAX_VARCHAR2_BYTES, Math.max(0, bytes)));
}

function characterType(length: number, fixed: boolean, characters: boolean): ColumnDataType {
  const type = fixed ? oracleChar(Math.min(MAX_CHAR_BYTES, Math.max(0, length))) : varchar2(length);
  return characters ? { ...type, charSemantics: true } : type;
}

function isByteSemanticsText(operand: Operand): boolean {
  return !operand.constant && isCharacter(operand.type) && !inCharacters(operand.type);
}

function resultInCharacters(operands: readonly Operand[], rule: CommonTypeRule): boolean {
  if (LEADING_UNIT_RULES.has(rule)) return inCharacters(operands[0].type);
  if (rule === 'union') return inCharacters(operands[operands.length - 1].type);
  return operands.some(operand => inCharacters(operand.type)) && !operands.some(isByteSemanticsText);
}

function declaredLength(type: ColumnDataType, characters: boolean, bytesPerCharacter: number): number {
  const declared = type.precision ?? MAX_VARCHAR2_BYTES;
  return inCharacters(type) && !characters ? declared * bytesPerCharacter : declared;
}

function numericResult(types: readonly ColumnDataType[]): ColumnDataType {
  if (types.some(type => type.name === 'BINARY_DOUBLE')) return parseOracleType('BINARY_DOUBLE');
  if (types.some(type => type.name === 'BINARY_FLOAT')) return parseOracleType('BINARY_FLOAT');
  return oracleNumber();
}

function isNullLiteral(expr: Expression): boolean {
  return expr.type === 'Literal' && expr.dataType === 'null';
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
    case 'Identifier': return expr.table === undefined && BINARY_FLOATING_CONSTANTS.has(expr.name.toUpperCase());
    case 'ParenExpr': return isConstant(expr.expr);
    case 'UnaryExpr': return (expr.operator === '-' || expr.operator === '+') && isConstant(expr.operand);
    case 'BinaryExpr': return isConstant(expr.left) && isConstant(expr.right);
    case 'FunctionCall': {
      const name = expr.name.toUpperCase();
      return expr.schema === undefined && expr.over === undefined && expr.withinGroup === undefined
        && !XML_CALLS.has(name) && !isAggregateFunction(name) && !CONTEXT_FUNCTIONS.has(name) && expr.args.every(isConstant);
    }
    default: return false;
  }
}

const WIDENED_DATE_TIME_RULES: ReadonlySet<CommonTypeRule> = new Set(['union', 'case', 'coalesce']);
const DATE_TIME_RANKS: readonly (DateTimeKind | null)[] = ['DATE', 'TIMESTAMP', 'TIMESTAMP WITH LOCAL TIME ZONE', 'TIMESTAMP WITH TIME ZONE'];

function commonOperandType(operands: readonly Operand[], rule: CommonTypeRule, bytesPerCharacter: number): ColumnDataType {
  const valued = operands.filter(operand => !isNullType(operand.type));
  const leading = valued[0]?.type;
  if (leading === undefined) return oracleVarchar2(0);
  if (IDENTITY_RULES.has(rule) && valued.every(operand => sameType(operand.type, leading))) return leading;
  if (isCharacter(leading)) {
    const characters = resultInCharacters(valued, rule);
    const sized = rule === 'decode' ? valued.filter(operand => isCharacter(operand.type)) : valued;
    const length = Math.max(...sized.map(operand => declaredLength(operand.type, characters, bytesPerCharacter)));
    const fixed = FIXED_LENGTH_RULES.has(rule) && valued.every(operand => operand.type.name === 'CHAR' && sameType(operand.type, leading));
    return characterType(length, fixed, characters);
  }
  if (isNumeric(leading)) return numericResult(valued.map(operand => operand.type));
  if (WIDENED_DATE_TIME_RULES.has(rule) && dateTimeKindOf(leading.name) !== null) return widestDateTime(valued.map(operand => operand.type));
  return leading;
}

function widestDateTime(types: readonly ColumnDataType[]): ColumnDataType {
  const rankOf = (type: ColumnDataType): number => DATE_TIME_RANKS.indexOf(dateTimeKindOf(type.name)!);
  const widest = types.reduce((best, type) => (rankOf(type) > rankOf(best) ? type : best));
  if (widest.baseType !== 'TIMESTAMP') return widest;
  return { ...widest, precision: Math.max(...types.filter(type => type.baseType === 'TIMESTAMP').map(type => type.precision ?? 6)) };
}

export function commonType(types: readonly ColumnDataType[], rule: CommonTypeRule, bytesPerCharacter: number): ColumnDataType {
  return commonOperandType(types.map(type => ({ type, constant: false })), rule, bytesPerCharacter);
}

class ExpressionTyper {
  constructor(private readonly scope: ExpressionTypeScope) {}

  typeOf(expr: Expression): ColumnDataType {
    const type = this.ruleType(expr);
    if (!isCharacter(type) || expr.type === 'Literal' || expr.type === 'CastExpr' || !isConstant(expr) || this.callsStoredFunction(expr) || this.containsFormattedNumber(expr) || (expr.type === 'FunctionCall' && expr.name.toUpperCase().startsWith('JSON_'))) return type;
    const folded = this.scope.constantValue(expr);
    if (folded === undefined) return type;
    const bytes = folded.value === null || folded.value === undefined ? 0 : encoder.encode(String(folded.value)).length;
    return type.name === 'CHAR' ? oracleChar(bytes) : varchar2(bytes);
  }

  private containsFormattedNumber(expr: Expression): boolean {
    if (expr.type === 'ParenExpr') return this.containsFormattedNumber(expr.expr);
    if (expr.type === 'BinaryExpr') return this.containsFormattedNumber(expr.left) || this.containsFormattedNumber(expr.right);
    return this.formatsNumber(expr) || (expr.type === 'FunctionCall' && expr.args.some(argument => this.containsFormattedNumber(argument)));
  }

  private formatsNumber(expr: Expression): boolean {
    return expr.type === 'FunctionCall' && expr.name.toUpperCase() === 'TO_CHAR' && expr.args.length > 1 && isNumeric(this.typeOf(expr.args[0]));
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
        if (expr.operator === 'PRIOR' || expr.operator === '+') return this.typeOf(expr.operand);
        return expr.operator === '-' ? numericResult([this.typeOf(expr.operand)]) : parseOracleType('BOOLEAN');
      case 'BinaryExpr':
        return expr.operator === '||' ? this.concatenationType([expr.left, expr.right], true) : this.binaryType(expr.operator, this.typeOf(expr.left), this.typeOf(expr.right));
      case 'CaseExpr':
        return this.caseType(expr);
      case 'CastExpr':
        if (expr.validate !== undefined) return oracleNumber();
        return parseOracleType(expr.targetType.name, expr.targetType.precision, expr.targetType.scale, expr.targetType.lengthUnit);
      case 'AttributeAssignExpr':
        return this.typeOf(expr.holder);
      case 'AttributeExpr':
        return this.scope.attributeType?.(expr) ?? varchar2(MAX_VARCHAR2_BYTES);
      case 'SubqueryExpr':
        return this.scope.subqueryType(expr.query) ?? varchar2(MAX_VARCHAR2_BYTES);
      case 'FunctionCall':
        return this.functionType(expr);
      case 'SequenceExpr':
        return oracleNumber();
      case 'BindVariable':
        return UNSIZED_TEXT;
      case 'BetweenExpr':
      case 'InExpr':
      case 'LikeExpr':
      case 'IsNullExpr':
      case 'IsFloatingClassExpr':
        return parseOracleType('BOOLEAN');
      default:
        return varchar2(MAX_VARCHAR2_BYTES);
    }
  }

  private callsStoredFunction(expr: Expression): boolean {
    return expr.type === 'FunctionCall' && this.scope.storedFunctionReturnType?.(expr.name) !== undefined;
  }

  private literalType(expr: LiteralExpr): ColumnDataType {
    if (expr.aggregatedXml === true) return { ...parseOracleType('XMLTYPE'), name: AGGREGATED_XML };
    if (expr.settledAs !== undefined) return expr.settledAs;
    switch (expr.dataType) {
      case 'number': return expr.binaryFloating ? parseOracleType(expr.binaryFloating) : oracleNumber();
      case 'string': return oracleChar(encoder.encode(String(expr.value)).length);
      case 'null': return expr.emptyString === true ? oracleChar(0) : oracleVarchar2(0);
      case 'boolean': return parseOracleType('BOOLEAN');
      case 'date': return oracleDate();
      case 'timestamp': return parseOracleType(/[+-]\d\d:\d\d$|\bUTC\b/.test(String(expr.value)) ? 'TIMESTAMP WITH TIME ZONE' : 'TIMESTAMP', 9);
      case 'interval': return /:/.test(String(expr.value)) ? parseOracleType('INTERVAL DAY TO SECOND', expr.intervalPrecision?.leading, expr.intervalPrecision?.fraction) : parseOracleType('INTERVAL YEAR TO MONTH', expr.intervalPrecision?.leading);
      default: return varchar2(MAX_VARCHAR2_BYTES);
    }
  }

  private declaredFunctionType(name: string): ColumnDataType | undefined {
    const declared = this.scope.storedFunctionReturnType?.(name)?.toUpperCase();
    if (declared === undefined) return undefined;
    if (/^(?:NUMBER|INTEGER|INT|PLS_INTEGER|BINARY_INTEGER|NATURAL|POSITIVE|SIMPLE_INTEGER)$/.test(declared)) return parseOracleType('NUMBER');
    return declared === 'DATE' ? oracleDate() : undefined;
  }

  private identifierType(expr: IdentifierExpr): ColumnDataType {
    const declared = this.scope.columnType(expr);
    if (declared) return declared;
    if (expr.table) return varchar2(MAX_VARCHAR2_BYTES);
    const floatingConstant = BINARY_FLOATING_CONSTANTS.get(expr.name.toUpperCase());
    if (floatingConstant) return parseOracleType(floatingConstant.type);
    switch (expr.name.toUpperCase()) {
      case 'SYSDATE':
      case 'CURRENT_DATE':
        return oracleDate();
      case 'SYSTIMESTAMP':
      case 'CURRENT_TIMESTAMP':
        return parseOracleType('TIMESTAMP WITH TIME ZONE', 6);
      case 'LOCALTIMESTAMP':
        return parseOracleType('TIMESTAMP', 6);
      case 'DBTIMEZONE':
        return varchar2(DBTIMEZONE_BYTES);
      case 'SESSIONTIMEZONE':
        return varchar2(SESSIONTIMEZONE_BYTES);
      case 'USER':
        return varchar2(USER_NAME_BYTES);
      case 'UID':
      case 'ROWNUM':
      case 'LEVEL':
        return oracleNumber();
      case 'ROWID':
        return parseOracleType('ROWID');
      default:
        return this.declaredFunctionType(expr.name) ?? varchar2(MAX_VARCHAR2_BYTES);
    }
  }

  private operand(expr: Expression): Operand {
    return { type: this.typeOf(expr), constant: isConstant(expr) };
  }

  private commonResultType(results: readonly Expression[], rule: CommonTypeRule): ColumnDataType {
    return commonOperandType(results.map(result => this.operand(result)), rule, this.scope.bytesPerCharacter);
  }

  private caseType(expr: CaseExpr): ColumnDataType {
    const folded = this.foldedCase(expr);
    if (folded === null) return this.unmatchedResultType(expr.whenClauses[0]?.then);
    if (folded !== undefined && !this.isDateTime(folded)) return this.typeOf(folded);
    return this.commonResultType([...expr.whenClauses.map(clause => clause.then), ...(expr.elseClause ? [expr.elseClause] : [])], 'case');
  }

  private isDateTime(expr: Expression): boolean {
    return dateTimeKindOf(this.typeOf(expr).name) !== null;
  }

  private unmatchedResultType(first: Expression | undefined): ColumnDataType {
    if (first === undefined) return oracleVarchar2(0);
    const type = this.typeOf(first);
    return type.baseType === 'VARCHAR' || type.baseType === 'CHAR' ? oracleVarchar2(0) : type;
  }

  private foldedCase(expr: CaseExpr): Expression | null | undefined {
    if (expr.operand !== undefined && isNullLiteral(expr.operand)) return undefined;
    for (const clause of expr.whenClauses) {
      const matched = expr.operand === undefined ? this.constantCondition(clause.when) : this.constantEquality(expr.operand, clause.when, false);
      if (matched === undefined) return undefined;
      if (matched) return clause.then;
    }
    if (expr.elseClause === undefined) return null;
    return isNullLiteral(expr.elseClause) ? undefined : expr.elseClause;
  }

  private foldedDecode(args: readonly Expression[]): Expression | null | undefined {
    const [subject, ...pairs] = args;
    if (subject === undefined) return undefined;
    for (let index = 0; index + 1 < pairs.length; index += 2) {
      const matched = this.constantEquality(subject, pairs[index], true);
      if (matched === undefined) return undefined;
      if (matched) return pairs[index + 1];
    }
    return pairs.length % 2 === 1 ? pairs[pairs.length - 1] : null;
  }

  private constantCondition(condition: Expression): boolean | undefined {
    if (condition.type !== 'BinaryExpr' || condition.operator !== '=') return undefined;
    return this.constantEquality(condition.left, condition.right, false);
  }

  private constantEquality(left: Expression, right: Expression, nullsMatch: boolean): boolean | undefined {
    if (!isConstant(left) || !isConstant(right)) return undefined;
    const leftValue = this.scope.constantValue(left);
    const rightValue = this.scope.constantValue(right);
    if (leftValue === undefined || rightValue === undefined) return undefined;
    if (leftValue.value === null || rightValue.value === null) return nullsMatch && leftValue.value === rightValue.value;
    return String(leftValue.value) === String(rightValue.value);
  }

  private concatenationType(parts: readonly Expression[], keepsFixedLength: boolean): ColumnDataType {
    const operands = parts.map(part => this.operand(part));
    const characters = resultInCharacters(operands, 'nvl');
    const length = operands.reduce((total, operand) => total + (characters ? this.characterCount(operand.type) : this.textBytes(operand.type)), 0);
    return characterType(length, keepsFixedLength && operands.every(operand => operand.type.name === 'CHAR'), characters);
  }

  private binaryType(operator: string, left: ColumnDataType, right: ColumnDataType): ColumnDataType {
    if (operator === '+' || operator === '-') {
      if (isTemporal(left) && isTemporal(right) && operator === '-') {
        return left.baseType === 'DATE' && right.baseType === 'DATE' ? oracleNumber(undefined, 0) : parseOracleType('INTERVAL DAY TO SECOND', TIMESTAMP_DIFFERENCE_LEADING_PRECISION, Math.max(fractionalPrecision(left), fractionalPrecision(right)));
      }
      const widenedFraction = (type: ColumnDataType): ColumnDataType => (type.baseType === 'TIMESTAMP' ? parseOracleType(type.name.toUpperCase(), TIMESTAMP_ARITHMETIC_PRECISION) : type);
      if (isTemporal(left)) return isInterval(right) ? widenedFraction(left) : oracleDate();
      if (isTemporal(right) && operator === '+') return isInterval(left) ? widenedFraction(right) : oracleDate();
      if (isInterval(left) && isInterval(right)) return computedInterval(left);
    }
    if (operator === '*' || operator === '/') {
      if (isInterval(left)) return computedInterval(left);
      if (isInterval(right) && operator === '*') return computedInterval(right);
    }
    if (['+', '-', '*', '/'].includes(operator)) return numericResult([left, right]);
    return parseOracleType('BOOLEAN');
  }

  private functionType(expr: FunctionCallExpr): ColumnDataType {
    const name = expr.name.toUpperCase();
    const args = expr.args;
    const argType = (index: number): ColumnDataType => (args[index] === undefined ? oracleVarchar2(0) : this.typeOf(args[index]));
    if (expr.schema === undefined && CLOB_PRESERVING_FUNCTIONS.has(name) && args[0] !== undefined && argType(0).baseType === 'CLOB') return argType(0);
    if (XML_TYPED_CALLS.has(name) || (expr.schema?.toUpperCase() === 'DBMS_XMLGEN' && name === 'GETXMLTYPE')) return parseOracleType('XMLTYPE');
    if (expr.schema?.toUpperCase() === 'DBMS_XMLGEN') return parseOracleType(name === 'CONVERT' ? 'VARCHAR2' : 'CLOB');
    if (expr.schema?.toUpperCase() === 'DBMS_LOB' && name === 'SUBSTR') return oracleVarchar2(EXTENDED_VARCHAR2_BYTES);
    if (expr.schema?.toUpperCase() === 'UTL_RAW' && (name === 'CONCAT' || name === 'REVERSE' || name === 'SUBSTR')) return parseOracleType('RAW', 2000);
    if (CLOCK_TIMESTAMP_FUNCTIONS.has(name) && expr.schema === undefined) {
      const [digits] = args;
      return parseOracleType(name === 'LOCALTIMESTAMP' ? 'TIMESTAMP' : 'TIMESTAMP WITH TIME ZONE', digits?.type === 'Literal' ? Number(digits.value) : 6);
    }
    if (ARGUMENT_TYPED_FUNCTIONS.has(name)) {
      const type = argType(0);
      return isNumeric(type) ? numericResult([type]) : type;
    }
    if ((name === 'ROUND' || name === 'TRUNC') && args[0] !== undefined) {
      const type = argType(0);
      if (isTemporal(type)) return oracleDate();
      return args.length > 1 ? oracleNumber() : numericResult([type]);
    }
    if (ORDERED_SET_FUNCTIONS.has(name)) {
      const ordered = expr.withinGroup?.[0];
      const type = ordered === undefined ? oracleNumber() : this.typeOf(ordered.expr);
      return isNumeric(type) ? numericResult([type]) : type;
    }
    if (OPERAND_TYPED_NUMBER_FUNCTIONS.has(name)) return numericResult(name === 'MOD' || name === 'REMAINDER' ? args.map((_arg, index) => argType(index)) : [argType(0)]);
    if (NUMBER_RESULT_FUNCTIONS.has(name)) return oracleNumber();
    if (STATISTICAL_AGGREGATES.has(name)) return numericResult(args.map((_arg, index) => argType(index)));
    if (DATE_RESULT_FUNCTIONS.has(name)) return oracleDate();
    if (CASE_FUNCTIONS.has(name)) {
      const type = argType(0);
      return isCharacter(type) ? type : varchar2(this.textBytes(type));
    }
    if (LINGUISTIC_CASE_FUNCTIONS.has(name)) {
      const type = argType(0);
      return characterType(this.textBytes(type) * this.scope.bytesPerCharacter, type.name === 'CHAR', inCharacters(type));
    }
    switch (name) {
      case 'INITCAP':
      case 'TRIM':
      case 'LTRIM':
      case 'RTRIM':
      case 'REVERSE': {
        const type = argType(0);
        return characterType(this.characterCount(type), false, inCharacters(type));
      }
      case 'CONCAT':
        return this.concatenationType(args, false);
      case 'SUBSTR': {
        const type = argType(0);
        const characters = this.substrCharacters(this.characterCount(type), args[1], args[2]);
        return inCharacters(type) ? characterType(characters, false, true) : varchar2(characters * this.scope.bytesPerCharacter);
      }
      case 'SUBSTRB':
        return varchar2(this.substrCharacters(this.textBytes(argType(0)), args[1], args[2]));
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
      case 'REGEXP_SUBSTR': {
        const type = argType(0);
        return inCharacters(type) ? characterType(this.characterCount(type), false, true) : varchar2(this.textBytes(type) * this.scope.bytesPerCharacter);
      }
      case 'REGEXP_REPLACE':
        return characterType(MAX_VARCHAR2_BYTES, false, inCharacters(argType(0)));
      case 'XMLSERIALIZE': {
        const target = expr.xml?.targetType;
        return target === undefined ? parseOracleType('CLOB') : parseOracleType(target.name);
      }
      case 'XMLCAST': return parseOracleType(expr.xml!.targetType!.name, expr.xml!.targetType!.precision, expr.xml!.targetType!.scale);
      case 'XMLTYPE.GETCLOBVAL': return parseOracleType('CLOB');
      case 'XMLTYPE.EXISTSNODE':
      case 'XMLTYPE.GETNUMBERVAL':
      case 'XMLTYPE.ISFRAGMENT':
      case 'XMLISVALID': return oracleNumber();
      case 'XMLTYPE.GETSTRINGVAL':
      case 'XMLTYPE.GETROOTELEMENT':
      case 'EXTRACTVALUE': return varchar2(MAX_VARCHAR2_BYTES);
      case 'DUMP':
      case 'LISTAGG':
      case 'JSON_ARRAYAGG':
      case 'JSON_OBJECTAGG':
      case 'JSON_VALUE':
      case 'JSON_QUERY':
      case 'JSON_OBJECT':
      case 'JSON_ARRAY':
      case 'JSON_SERIALIZE': {
        const last = args[args.length - 1];
        const clause = last?.type === 'Literal' && typeof last.value === 'string' && last.value.startsWith('\u0001') ? last.value.slice(1) : '';
        const words = (JSON.parse(clause === '' ? '[]' : clause) as Array<{ text: string }>).map(token => token.text.toUpperCase());
        const returning = words.indexOf('RETURNING');
        if (returning >= 0 && words[returning + 1] === 'CLOB') return parseOracleType('CLOB');
        if (returning >= 0 && words[returning + 1] === 'VARCHAR2' && words[returning + 2] === '(') return varchar2(Number(words[returning + 3]));
        return varchar2(MAX_VARCHAR2_BYTES);
      }
      case 'JSON_MERGEPATCH':
        return varchar2(MAX_VARCHAR2_BYTES);
      case 'SOUNDEX':
        return varchar2(SOUNDEX_BYTES);
      case 'CHR':
        return varchar2(this.scope.bytesPerCharacter);
      case 'RAWTOHEX':
        return varchar2(2 * (argType(0).precision ?? MAX_VARCHAR2_BYTES / 2));
      case 'HEXTORAW': {
        const text = literalText(args[0]);
        return parseOracleType('RAW', Math.ceil((text === undefined ? this.textBytes(argType(0)) : text.length) / 2));
      }
      case 'ROWIDTOCHAR':
        return varchar2(ROWID_TEXT_BYTES);
      case 'CHARTOROWID':
        return parseOracleType('ROWID');
      case 'NUMTODSINTERVAL':
      case 'TO_DSINTERVAL':
        return parseOracleType('INTERVAL DAY TO SECOND', NUMTO_INTERVAL_PRECISION, NUMTO_INTERVAL_PRECISION);
      case 'NUMTOYMINTERVAL':
      case 'TO_YMINTERVAL':
        return parseOracleType('INTERVAL YEAR TO MONTH', NUMTO_INTERVAL_PRECISION);
      case 'STANDARD_HASH':
        return parseOracleType('RAW', DIGEST_BYTES[(literalText(args[1]) ?? 'SHA1').toUpperCase()] ?? SHA1_DIGEST_BYTES);
      case 'SYS_EXTRACT_UTC':
        return parseOracleType('TIMESTAMP', argType(0).precision ?? 6);
      case 'TZ_OFFSET':
        return varchar2(TZ_OFFSET_BYTES);
      case 'USERENV': {
        const parameter = (literalText(args[0]) ?? '').toUpperCase();
        if (USERENV_NUMBER_PARAMETERS.has(parameter)) return oracleNumber();
        return varchar2(USERENV_TEXT_BYTES[parameter] ?? MAX_VARCHAR2_BYTES);
      }
      case 'SYS_GUID':
        return parseOracleType('RAW', SYS_GUID_BYTES);
      case 'SYS_CONTEXT':
        return varchar2(SYS_CONTEXT_BYTES);
      case 'TO_CLOB':
        return { ...oracleClob(), precision: COMPUTED_CLOB_BYTES };
      case 'GET_DDL':
      case 'GET_DEPENDENT_DDL':
        return oracleClob();
      case 'TO_CHAR':
        return this.toCharType(argType(0), args[1]);
      case 'NVL':
        return this.commonResultType(args.slice(0, 2), 'nvl');
      case 'NVL2':
        return this.commonResultType(args.slice(1, 3), 'nvl');
      case 'DECODE': {
        const folded = this.foldedDecode(args);
        if (folded === null) return this.unmatchedResultType(args[2]);
        return this.commonResultType(folded !== undefined && !this.isDateTime(folded) ? [folded] : args.slice(1).filter((_arg, index, rest) => index % 2 === 1 || index === rest.length - 1), 'decode');
      }
      case 'GREATEST':
      case 'LEAST':
        return this.commonResultType(args, 'nvl');
      case 'COALESCE':
        return this.commonResultType(args, 'coalesce');
      case 'NULLIF':
        return argType(0);
      case 'TO_TIMESTAMP':
      case 'SCN_TO_TIMESTAMP':
        return parseOracleType('TIMESTAMP', 9);
      case 'TO_TIMESTAMP_TZ':
      case 'FROM_TZ':
        return parseOracleType('TIMESTAMP WITH TIME ZONE', 9);
      case 'TO_BINARY_DOUBLE':
        return parseOracleType('BINARY_DOUBLE');
      case 'TO_BINARY_FLOAT':
        return parseOracleType('BINARY_FLOAT');
      default: {
        const declared = expr.schema === undefined ? this.declaredFunctionType(name) : undefined;
        if (declared !== undefined) return declared;
        return varchar2(MAX_VARCHAR2_BYTES);
      }
    }
  }

  private toCharType(source: ColumnDataType, format: Expression | undefined): ColumnDataType {
    const model = literalText(format);
    if (format !== undefined && model === undefined) return varchar2(MAX_VARCHAR2_BYTES);
    if (isCharacter(source)) return inCharacters(source) ? source : varchar2(source.precision ?? MAX_VARCHAR2_BYTES);
    if (isNumeric(source)) return varchar2(model === undefined ? NUMBER_TEXT_BYTES : numberFormatLength(model));
    if (source.baseType === 'DATE') return varchar2(dateFormatLength(model ?? this.scope.dateFormat, this.scope.bytesPerCharacter, 'date'));
    if (source.baseType === 'TIMESTAMP') return varchar2(dateFormatLength(model ?? this.timestampFormatOf(source), this.scope.bytesPerCharacter, 'timestamp'));
    return varchar2(this.textBytes(source));
  }

  private timestampFormatOf(type: ColumnDataType): string {
    return type.name.toUpperCase() === 'TIMESTAMP WITH TIME ZONE' ? this.scope.timestampTzFormat : this.scope.timestampFormat;
  }

  private substrCharacters(capacity: number, start: Expression | undefined, length: Expression | undefined): number {
    const from = literalNumber(start);
    const count = literalNumber(length);
    const remaining = from === undefined || from === 0 ? capacity : from > 0 ? Math.max(0, capacity - from + 1) : Math.min(capacity, -from);
    return count === undefined ? remaining : Math.max(0, Math.min(count, remaining));
  }

  private characterCount(type: ColumnDataType): number {
    return inCharacters(type) ? type.precision ?? MAX_VARCHAR2_BYTES : this.textBytes(type);
  }

  private textBytes(type: ColumnDataType): number {
    if (inCharacters(type)) return (type.precision ?? MAX_VARCHAR2_BYTES) * this.scope.bytesPerCharacter;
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
