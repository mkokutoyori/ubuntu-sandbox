/**
 * Oracle scalar SQL function evaluation (UPPER, SUBSTR, NVL, TO_DATE,
 * SYS_CONTEXT, …), extracted from the OracleExecutor god class.
 *
 * The evaluator depends on a narrow {@link ScalarFunctionHost} interface
 * instead of the executor itself (Dependency Inversion): expression
 * recursion, value comparison and date formatting stay with the caller,
 * everything else lives here. Adding a function touches only this module.
 */


import { moduloOf, remainderOf } from './exactDivision';
import { backtraceLine } from '../plsql/PlsqlException';
import { isReservedSysPackage } from '../naming/SysPackages';
import { MAX_FRACTIONAL_PRECISION, parseNamedTimeZone, withFractionalPrecision } from '../time/OracleTimeZone';
import { dateTimeKindOf, DateTimeValue, isFullCellText } from '../plsql/DateTimeValue';
import { extractIntervalField } from './intervalValue';
import { transactionXid } from '../storage/UndoSegments';
import { checkFunctionArity, firstExtraArgument } from './functionArity';
import type { TimeZone } from '@/network/core/time/TimeZone';

import type { FunctionCallExpr, Expression } from '../../engine/parser/ASTNode';
import { OracleError } from '../../engine/types/DatabaseError';
import { PlsqlException } from '../plsql/PlsqlException';
import { invalidNumber, oracleFailure, oracleFailureAt } from '../OracleFailure';
import type { CellValue, StorageRow, ColumnMeta as StorageColMeta } from '../../engine/storage/BaseStorage';
import type { ExecutionContext } from '../../engine/executor/BaseExecutor';
// Date parsing/formatting lives in one place — dateSupport — so the SQL
// scalar evaluator and the PL/SQL interpreter cannot drift apart.
import { DEFAULT_TIMESTAMP_FORMAT, coerceDateValue as coerceDate, formatDateValue as formatDate, fractionTextOf, instantMsOf, parseDateText, parseTimestampText, parseZonedTimestampText, wallTimestampOf, zoneTextOf } from './dateSupport';
import { withFractionDigits, renderDateFormat, tokenizeDateInputFormat, type DateTextLocale } from './dateFormatModel';
import { isCharacterType, parseOracleType } from '../../engine/catalog/DataType';
import { ORACLE_ERRORS, oracleError, oracleErrorCode } from '../OracleConfig';
import { RawValue, rawCell } from './RawValue';
import { collationFor, binarySortKeyHex } from '../nls/Collation';
import { DEFAULT_NUMBER_LOCALE, dateLanguageWith, sortNameWith, numberLocaleWith, type NlsSettings, type NumberLocale } from '../nls/NlsSettings';
import { formatNumberModel, implicitCharacterText, numberText, parseNumberModel } from './numberFormatModel';
import { roundNumber, truncateNumber } from './numericFunctions';
import { binaryFloatingAsNumber, binaryFloatingDump, binaryFloatingText, binaryFloatingTypeOf, parseBinaryFloating, roundBinaryFloating, toBinaryFloating } from './binaryFloating';
import type { ColumnDataType } from '../../engine/catalog/DataType';
import { createDefaultSqlFunctionRegistry } from './index';
import { CHAR_DUMP_TYPE, RAW_DUMP_TYPE, VARCHAR2_DUMP_TYPE, dumpText } from './extendedFunctions';
import { userenvFunctionAccepts, userenvFunctionReturnsNumber } from '../executor/ExpressionTypes';
import type { SqlFunctionContext } from './types';
import {
  addMonths, attachTimeZone, roundDate, extractField, extractUtc, lastDay, monthsBetween, newTime, nextDay, truncateDate,
} from './dateArithmetic';
import { hostNowMs } from '../time/OracleHostClock';
import { DATE_BYTES, momentBytes } from '../storage/BlockModel';

// Re-exported under their historical names for existing consumers.
export { coerceDate, formatDate };

/** Services the evaluator needs from the executing engine. */
export interface ScalarFunctionHost {
  evaluateExpression(expr: Expression, row: StorageRow, columns: StorageColMeta[]): CellValue;
  expressionType(expr: Expression, columns: StorageColMeta[]): ColumnDataType;
  compareValues(a: CellValue, b: CellValue): number;
  metadataFunction(name: import('../metadata/MetadataApi').MetadataFunction, args: CellValue[]): CellValue;
  schemaExists(name: string): boolean;
  objectVisible(qualifier: string | null, name: string): boolean;
  getContext(): ExecutionContext;
  serverZone(): TimeZone | null;
  clockText(): { sysdate: string; systimestamp: string; currentTimestamp: string; localTimestamp: string; sessionTimeZone: string };
  /** Optional SQL→PL/SQL bridge for stored functions (SELECT pkg.fn(…)). */
  callStoredFunction?(qualifiedName: string, args: CellValue[], argNames?: (string | null)[]): { handled: boolean; value: CellValue };
  constructType?(qualifiedName: string, args: CellValue[], call?: FunctionCallExpr): CellValue | undefined;
  /** Read a BFILE's host content (directory + filename); null when the file is absent. */
  readBfile?(directory: string, filename: string): string | null;
  currentScn(): number;
  scnAt?(timeMs: number): number | null;
  timeOfScn?(scn: number): number | null;
  packageExecutable?(packageName: string): boolean;
  activeTransactionId?(): number | null;
  userId?(username: string): number | null;
  applicationContextValue?(namespace: string, attribute: string): string | null;
  sysGuid(): CellValue;
  characterAsDateTime(value: CellValue, source: ColumnDataType, target: ColumnDataType, offset: number | undefined): CellValue;
  callOut?(): import('../network/UtlNetworkEngine').UtlNetworkEngine | undefined;
}

const DATE_TYPE = parseOracleType('DATE');

const PUBLIC_PACKAGES_CHECKED_FOR_EXECUTE: ReadonlySet<string> = new Set(['UTL_HTTP', 'UTL_INADDR']);

const checkedForExecute = (packageName: string): boolean => PUBLIC_PACKAGES_CHECKED_FOR_EXECUTE.has(packageName) || isReservedSysPackage(packageName);

function parseBfileLocator(v: CellValue): { dir: string; file: string } | null {
  if (typeof v !== 'string' || !v.startsWith('BFILE:')) return null;
  const rest = v.slice('BFILE:'.length);
  const slash = rest.indexOf('/');
  if (slash < 0) return null;
  return { dir: rest.slice(0, slash), file: rest.slice(slash + 1) };
}

function dumpDate(value: Date, stored: boolean): string {
  const fields = [value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate(), value.getUTCHours(), value.getUTCMinutes(), value.getUTCSeconds()];
  const bytes = stored
    ? [Math.floor(fields[0] / 100) + 100, (fields[0] % 100) + 100, fields[1], fields[2], fields[3] + 1, fields[4] + 1, fields[5] + 1]
    : [fields[0] & 0xff, fields[0] >> 8, fields[1], fields[2], fields[3], fields[4], fields[5], 0];
  return `Typ=${stored ? 12 : 13} Len=${bytes.length}: ${bytes.join(',')}`;
}

const BINARY_FLOATING_ARGUMENT_FUNCTIONS: ReadonlySet<string> = new Set(['DUMP', 'ROUND', 'TO_CHAR', 'TO_NUMBER']);

/** Built-in packages whose members this evaluator implements inline. */
const BUILTIN_PACKAGES = new Set([
  'DBMS_RANDOM', 'DBMS_LOCK', 'DBMS_UTILITY', 'DBMS_METADATA',
  'DBMS_STATS', 'DBMS_LOB', 'DBMS_FLASHBACK', 'DBMS_TRANSACTION',
]);

const NUMERIC_ARGUMENTS: Readonly<Record<string, readonly number[]>> = {
  ABS: [0], CEIL: [0], FLOOR: [0], SIGN: [0], SQRT: [0], EXP: [0], LN: [0], SIN: [0], COS: [0], TAN: [0], MOD: [0, 1], REMAINDER: [0, 1], POWER: [0, 1], LOG: [0, 1],
  ROUND: [0, 1], TRUNC: [0, 1], SUBSTR: [1, 2], LPAD: [1], RPAD: [1], INSTR: [2, 3], CHR: [0], ADD_MONTHS: [1], SYS_CONTEXT: [2],
};

const SYS_CONTEXT_DEFAULT_LENGTH = 256;
const USERENV_ENTRY_ID = 0;
const SYS_CONTEXT_MAX_LENGTH = 4000;

export const CONVERSION_ERROR_CODES: ReadonlySet<number> = new Set([1722, 1830, 1839, 1840, 1841, 1843, 1847, 1848, 1858, 1861, 1873, 1876, 1877, 1878, 1880, 1881, 1882, 1883, 1884]);

const USERENV_ACCOUNT_IDS: Record<string, string> = { SESSION_USERID: 'SESSION_USER', CURRENT_USERID: 'CURRENT_USER', CURRENT_SCHEMAID: 'CURRENT_SCHEMA', PROXY_USERID: 'PROXY_USER' };

const DATE_AS_TEXT_FUNCTIONS: ReadonlySet<string> = new Set(['LENGTH', 'LENGTHB', 'SUBSTR', 'UPPER', 'LOWER', 'INITCAP', 'LPAD', 'RPAD', 'CONCAT', 'INSTR', 'LTRIM', 'RTRIM', 'TRIM', 'REPLACE', 'TRANSLATE', 'ASCII', 'REGEXP_LIKE', 'REGEXP_SUBSTR', 'REGEXP_INSTR', 'REGEXP_REPLACE', 'REGEXP_COUNT']);

const withinPublicFunction = (name: string, template: string): Error => oracleFailure([template, backtraceLine(`SYS.${name}`, 1)].join('\n'));

export class ScalarFunctionEvaluator {
  constructor(private readonly host: ScalarFunctionHost) {}

  private numberLocale(parameterString: CellValue | undefined): NumberLocale {
    const session = this.host.getContext().session as { nls?: NlsSettings } | undefined;
    const base = session?.nls?.numberLocale() ?? DEFAULT_NUMBER_LOCALE;
    return parameterString == null ? base : numberLocaleWith(base, String(parameterString));
  }

  private clockAtPrecision(expr: FunctionCallExpr, timestamp: string, digits: CellValue | undefined): string {
    if (digits === undefined || digits === null) return timestamp;
    if (Number(digits) > MAX_FRACTIONAL_PRECISION) this.atArgument(expr, 0, () => { throw oracleFailure(ORACLE_ERRORS.ORA_30088); });
    return withFractionalPrecision(timestamp, Number(digits));
  }

  private dateLocale(expr: FunctionCallExpr, parameterString: CellValue | undefined): DateTextLocale {
    const given = parameterString == null ? undefined : this.atArgument(expr, 2, () => dateLanguageWith(String(parameterString)));
    const locale = this.sessionLocale();
    return given === undefined ? locale : { ...locale, language: given };
  }

  private sessionLocale(): DateTextLocale {
    return (this.host.getContext().session as { nls?: NlsSettings } | undefined)?.nls?.dateTextLocale() ?? {};
  }

  dateTimeAsText(value: string | Date, type: ColumnDataType): string | Date {
    const wall = dateTimeKindOf(type.name) === null ? null : this.wallDate(value);
    return wall === null ? value : this.shownDateTime(wall, value, type, this.sessionLocale());
  }

  private shownDateTime(wall: Date, value: CellValue, type: ColumnDataType, locale: DateTextLocale): string {
    const session = this.host.getContext().session as { nlsDateFormat?: string; nlsTimestampFormat?: string; nlsTimestampTzFormat?: string } | undefined;
    if (type.baseType !== 'TIMESTAMP') return renderDateFormat(wall, session?.nlsDateFormat ?? 'DD-MON-RR', 'date', locale);
    const zoned = dateTimeKindOf(type.name) === 'TIMESTAMP WITH TIME ZONE';
    const model = (zoned ? session?.nlsTimestampTzFormat : session?.nlsTimestampFormat) ?? (zoned ? `${DEFAULT_TIMESTAMP_FORMAT} TZR` : DEFAULT_TIMESTAMP_FORMAT);
    const digits = type.precision ?? 6;
    return renderDateFormat(wall, withFractionDigits(model, digits), 'timestamp', {
      fraction: (fractionTextOf(value) ?? '').padEnd(digits, '0').slice(0, digits), zone: zoneTextOf(value) ?? (zoned ? '+00:00' : undefined), ...locale,
    });
  }

  private dateArgument(expr: FunctionCallExpr, index: number, args: readonly CellValue[], columns: StorageColMeta[]): Date | null {
    return this.wallDate(this.host.characterAsDateTime(args[index], this.host.expressionType(expr.args[index], columns), DATE_TYPE, expr.args[index].position.offset));
  }

  private likeFirstDateTime(expr: FunctionCallExpr, args: CellValue[], columns: StorageColMeta[]): CellValue[] {
    if (typeof args[0] === 'number' || !args.some((value, index) => index > 0 && typeof value === 'string')) return args;
    const target = this.host.expressionType(expr.args[0], columns);
    return args.map((value, index) => (index === 0 ? value : this.host.characterAsDateTime(value, this.host.expressionType(expr.args[index], columns), target, expr.args[index].position.offset)));
  }

  private wallDate(value: CellValue): Date | null {
    return coerceDate(value, this.host.serverZone());
  }

  private atFunction<T>(expr: FunctionCallExpr, evaluate: () => T): T {
    try {
      return evaluate();
    } catch (error) {
      if (!(error instanceof OracleError) || error.position !== undefined) throw error;
      throw new OracleError(oracleErrorCode(error.message), error.message, expr.position.offset);
    }
  }

  private likeFirstArgument(expr: FunctionCallExpr, args: CellValue[]): CellValue[] {
    if (typeof args[0] !== 'number') return args.map((value, index) => (index > 0 && typeof value === 'number' ? String(value) : value));
    return args.map((value, index) => {
      if (typeof value !== 'string') return value;
      const trimmed = value.trim();
      if (trimmed === '' || !Number.isFinite(Number(trimmed))) this.atArgument(expr, index, () => { throw invalidNumber(); });
      return Number(trimmed);
    });
  }

  private atArgument<T>(expr: FunctionCallExpr, index: number, evaluate: () => T): T {
    try {
      return evaluate();
    } catch (error) {
      const argument = expr.args[index];
      if (!(error instanceof OracleError) || error.position !== undefined || argument === undefined) throw error;
      if (argument.type === 'Identifier' && expr.name.toUpperCase() === 'TO_NUMBER' && error.message === oracleError(ORACLE_ERRORS.ORA_01722)) throw new OracleError(oracleErrorCode(error.message), error.message, expr.position.offset);
      throw new OracleError(oracleErrorCode(error.message), error.message, argument.position.offset);
    }
  }

  private requireNumericArguments(expr: FunctionCallExpr, name: string, args: CellValue[]): void {
    for (const index of NUMERIC_ARGUMENTS[name] ?? []) {
      const value = args[index];
      if (typeof value !== 'string') continue;
      if ((name === 'ROUND' || name === 'TRUNC') && (args[0] == null || args[0] instanceof Date || (typeof args[0] === 'string' && this.wallDate(args[0]) != null))) continue;
      const trimmed = value.trim();
      if (trimmed === '' || !Number.isFinite(Number(trimmed))) this.atArgument(expr, index, () => { throw invalidNumber(); });
    }
    if (name === 'HEXTORAW' && args[0] != null && !/^[0-9A-Fa-f]*$/.test(String(args[0]))) this.atArgument(expr, 0, () => { throw oracleFailure(ORACLE_ERRORS.ORA_01465); });
    if (name === 'CHR' && args[0] != null && (Number(args[0]) < 0 || Number(args[0]) >= 2 ** 32)) this.atFunction(expr, () => { throw oracleFailure(ORACLE_ERRORS.ORA_01426); });
  }

  evaluate(expr: FunctionCallExpr, row: StorageRow, columns: StorageColMeta[]): CellValue {
    if (expr.conversionDefault === undefined) return this.evaluateCall(expr, row, columns);
    try {
      return this.evaluateCall(expr, row, columns);
    } catch (error) {
      if (!(error instanceof OracleError) || !CONVERSION_ERROR_CODES.has(oracleErrorCode(error.message))) throw error;
      const fallback = this.host.evaluateExpression(expr.conversionDefault, row, columns);
      if (expr.name.toUpperCase() !== 'TO_NUMBER' || typeof fallback !== 'string') return fallback;
      const defaultAsArgument: FunctionCallExpr = { ...expr, args: [expr.conversionDefault], conversionDefault: undefined };
      try {
        return this.evaluateCall(defaultAsArgument, row, columns);
      } catch (failure) {
        if (failure instanceof OracleError && failure.position === undefined) throw new OracleError(oracleErrorCode(failure.message), failure.message, expr.conversionDefault.position.offset);
        throw failure;
      }
    }
  }

  private evaluateCall(expr: FunctionCallExpr, row: StorageRow, columns: StorageColMeta[]): CellValue {
    const name = expr.name.toUpperCase();
    const evaluated = expr.args.map(a => this.host.evaluateExpression(a, row, columns));
    const args = expr.schema === undefined && DATE_AS_TEXT_FUNCTIONS.has(name)
      ? evaluated.map((value, index) => (typeof value === 'string' || value instanceof Date ? this.dateTimeAsText(value, this.host.expressionType(expr.args[index], columns)) : value))
      : evaluated;

    // A qualified name (PKG.FN) only matches built-in package members; plain
    // scalar builtins must not shadow it (SELECT NO_PKG.UPPER(...) is 904).
    const qualifier = expr.schema?.toUpperCase();
    if (qualifier !== undefined && checkedForExecute(qualifier) && this.host.packageExecutable?.(qualifier) === false) return this.resolveNonBuiltin(`${qualifier}.${name}`, args, expr, columns);
    const registered = qualifier === 'DBMS_LOB' && ['SUBSTR', 'INSTR', 'COMPARE'].includes(name) ? this.registry.resolve(name, qualifier) : undefined;
    if (registered !== undefined) return registered(args, this.functionContext());
    if (qualifier && !BUILTIN_PACKAGES.has(qualifier)) {
      const packaged = this.registry.resolve(name, qualifier);
      if (packaged !== undefined) return this.atFunction(expr, () => packaged(args, this.functionContext()));
      return this.resolveNonBuiltin(`${qualifier}.${name}`, args, expr, columns);
    }

    const extraArgument = firstExtraArgument(name, args.length);
    if (extraArgument !== undefined) this.atArgument(expr, extraArgument, () => checkFunctionArity(name, args.length));
    this.atFunction(expr, () => checkFunctionArity(name, args.length));
    this.requireNumericArguments(expr, name, args);

    const floating = typeof args[0] === 'number' && BINARY_FLOATING_ARGUMENT_FUNCTIONS.has(name) ? binaryFloatingTypeOf(this.host.expressionType(expr.args[0], columns)) : null;
    if (floating !== null) {
      const value = toBinaryFloating(args[0] as number, floating);
      if (name === 'DUMP') return binaryFloatingDump(value, floating);
      if (name === 'ROUND' && args[1] === undefined) return roundBinaryFloating(value, floating);
      if (name === 'TO_CHAR' && args[1] == null) return binaryFloatingText(value, floating);
    }

    if (name === 'DUMP' && args[0] != null && this.host.expressionType(expr.args[0], columns)?.baseType === 'DATE') {
      const instant = this.wallDate(args[0]);
      if (instant !== null) return dumpDate(instant, (expr.args[0].type === 'Literal' && expr.args[0].settledAs !== undefined) || (expr.args[0].type === 'Identifier' && !/^(?:SYSDATE|CURRENT_DATE)$/i.test(expr.args[0].name)));
    }
    if (name === 'VSIZE' && args[0] != null) {
      const type = this.host.expressionType(expr.args[0], columns);
      const temporal = type?.baseType === 'DATE' ? DATE_BYTES : momentBytes(args[0], type?.name ?? '');
      if (temporal !== null) return temporal;
    }
    if (name === 'DUMP' && (typeof args[0] === 'string' || args[0] instanceof RawValue)) {
      const baseType = this.host.expressionType(expr.args[0], columns).baseType;
      return dumpText(String(args[0]), args[1], args[0] instanceof RawValue ? RAW_DUMP_TYPE : baseType === 'CHAR' ? CHAR_DUMP_TYPE : baseType === 'RAW' ? RAW_DUMP_TYPE : VARCHAR2_DUMP_TYPE);
    }

    switch (name) {
      // Numeric functions
      case 'ABS': return args[0] != null ? Math.abs(Number(args[0])) : null;
      case 'CEIL': return args[0] != null ? Math.ceil(Number(args[0])) : null;
      case 'FLOOR': return args[0] != null ? Math.floor(Number(args[0])) : null;
      case 'ROUND': {
        if (args[0] == null) return null;
        const roundedDate = typeof args[0] === 'string' || args[0] instanceof Date ? this.wallDate(args[0]) : null;
        if (roundedDate != null) return formatDate(roundDate(roundedDate, args[1] != null ? String(args[1]) : null));
        return roundNumber(Number(args[0]), args[1] != null ? Number(args[1]) : 0);
      }
      case 'TRUNC': {
        if (args[0] == null) return null;
        const asDate = typeof args[0] === 'string' || args[0] instanceof Date ? this.wallDate(args[0]) : null;
        if (asDate != null) return formatDate(truncateDate(asDate, args[1] != null ? String(args[1]) : null));
        return truncateNumber(Number(args[0]), args[1] != null ? Number(args[1]) : 0);
      }
      case 'ADD_MONTHS': {
        if (args[0] == null || args[1] == null) return null;
        const base = this.dateArgument(expr, 0, args, columns);
        return base == null ? null : formatDate(addMonths(base, Number(args[1])));
      }
      case 'MONTHS_BETWEEN': {
        if (args[0] == null || args[1] == null) return null;
        const a = this.dateArgument(expr, 0, args, columns);
        const b = this.dateArgument(expr, 1, args, columns);
        return a && b ? monthsBetween(a, b) : null;
      }
      case 'NEXT_DAY': {
        if (args[0] == null || args[1] == null) return null;
        const base = this.dateArgument(expr, 0, args, columns);
        const next = base ? this.atArgument(expr, 1, () => nextDay(base, args[1] as string | number, this.dateLocale(expr, null).language)) : null;
        return next ? formatDate(next) : null;
      }
      case 'LAST_DAY': {
        if (args[0] == null) return null;
        const base = this.dateArgument(expr, 0, args, columns);
        return base ? formatDate(lastDay(base)) : null;
      }
      case 'TO_TIMESTAMP': {
        if (args[0] == null || args[0] === '') return null;
        const text = String(args[0]);
        const session = this.host.getContext().session as { nlsTimestampFormat?: string } | undefined;
        const locale = this.dateLocale(expr, args[2]);
        return this.atArgument(expr, 0, () => parseTimestampText(text, args[1] != null ? String(args[1]) : session?.nlsTimestampFormat ?? DEFAULT_TIMESTAMP_FORMAT, locale));
      }
      case 'TO_TIMESTAMP_TZ': {
        if (args.length === 0) throw oracleFailure(ORACLE_ERRORS.ORA_00938);
        if (args[0] == null || args[0] === '') return null;
        const text = String(args[0]);
        const locale = this.dateLocale(expr, args[2]);
        return this.atArgument(expr, 0, () => {
          const session = this.host.getContext().session as { nlsTimestampTzFormat?: string } | undefined;
          const { wall, zone } = parseZonedTimestampText(text, args[1] != null ? String(args[1]) : session?.nlsTimestampTzFormat ?? `${DEFAULT_TIMESTAMP_FORMAT} TZR`, locale);
          return attachTimeZone(wall, zone === '' ? this.host.clockText().sessionTimeZone : zone);
        });
      }
      case 'FROM_TZ': {
        if (args[0] == null || args[1] == null) return null;
        const zone = String(args[1]);
        this.atArgument(expr, 1, () => parseNamedTimeZone(zone));
        const wall = this.wallDate(args[0]);
        return wall ? attachTimeZone(`${formatDate(wall)}${/\.\d+/.exec(String(args[0]))?.[0] ?? ''}`, zone) : null;
      }
      case 'SYS_EXTRACT_UTC': {
        if (args[0] == null) return null;
        return extractUtc(String(args[0]));
      }
      case 'NEW_TIME': {
        if (args[0] == null || args[1] == null || args[2] == null) return null;
        const base = this.dateArgument(expr, 0, args, columns);
        return base ? formatDate(newTime(base, String(args[1]), String(args[2]))) : null;
      }
      case 'MOD': {
        if (args[0] == null || args[1] == null) return null;
        return moduloOf(Number(args[0]), Number(args[1]));
      }
      case 'REMAINDER': {
        if (args[0] == null || args[1] == null) return null;
        if (Number(args[1]) === 0 && expr.args.some(argument => binaryFloatingTypeOf(this.host.expressionType(argument, columns)) !== null)) return NaN;
        return this.atFunction(expr, () => remainderOf(Number(args[0]), Number(args[1])));
      }
      case 'SIGN': return args[0] != null ? Math.sign(Number(args[0])) : null;
      // Oracle: GREATEST/LEAST return NULL when ANY argument is NULL.
      case 'GREATEST':
        if (args.length === 0 || args.some(a => a == null)) return null;
        return this.likeFirstArgument(expr, this.likeFirstDateTime(expr, args, columns)).reduce<CellValue>((a, b) => (this.host.compareValues(a, b) >= 0 ? a : b), args[0]);
      case 'LEAST':
        if (args.length === 0 || args.some(a => a == null)) return null;
        return this.likeFirstArgument(expr, this.likeFirstDateTime(expr, args, columns)).reduce<CellValue>((a, b) => (this.host.compareValues(a, b) <= 0 ? a : b), args[0]);

      // Null handling
      case 'NVL': return args[0] ?? this.likeFirstDateTime(expr, args, columns)[1] ?? null;
      case 'NVL2': return args[0] != null ? (args[1] ?? null) : (args[2] ?? null);
      case 'COALESCE': return args.find(a => a != null) ?? null;
      case 'NULLIF': return this.host.compareValues(args[0], args[1]) === 0 ? null : args[0];
      case 'DECODE': return this.evaluateDecode(args);

      // EXTRACT(field FROM date) — parsed as EXTRACT(fieldLiteral, sourceExpr)
      case 'EXTRACT': {
        if (args.length < 2 || args[1] == null) return null;
        const fromInterval = typeof args[1] === 'string' ? extractIntervalField(args[1], String(args[0])) : null;
        if (fromInterval !== null) return fromInterval;
        const field = String(args[0]);
        if (isCharacterType(this.host.expressionType(expr.args[1], columns))) this.atArgument(expr, 1, () => { throw oracleFailure(ORACLE_ERRORS.ORA_30076); });
        const d = this.wallDate(args[1]);
        if (d === null) return null;
        if (/^(?:HOUR|MINUTE|SECOND|TIMEZONE_\w+)$/i.test(field) && this.host.expressionType(expr.args[1], columns).baseType === 'DATE') this.atArgument(expr, 1, () => { throw oracleFailure(ORACLE_ERRORS.ORA_30076); });
        const fraction = field.toUpperCase() === 'SECOND' ? fractionTextOf(args[1]) : undefined;
        return fraction === undefined ? extractField(d, field) : Number(`${d.getUTCSeconds()}.${fraction}`);
      }

      // Date functions
      case 'SYSDATE': return this.host.clockText().sysdate;
      case 'SYSTIMESTAMP': return this.clockAtPrecision(expr, this.host.clockText().systimestamp, args[0]);
      case 'CURRENT_TIMESTAMP': return this.clockAtPrecision(expr, this.host.clockText().currentTimestamp, args[0]);
      case 'LOCALTIMESTAMP': return this.clockAtPrecision(expr, this.host.clockText().localTimestamp, args[0]);
      case 'TIMESTAMP_TO_SCN': {
        if (args[0] == null) throw oracleFailure(ORACLE_ERRORS.ORA_01405);
        const instant = instantMsOf(args[0], this.host.serverZone());
        const scn = instant === null ? null : this.host.scnAt?.(instant) ?? null;
        if (scn === null) throw withinPublicFunction('TIMESTAMP_TO_SCN', ORACLE_ERRORS.ORA_08180);
        return scn;
      }
      case 'SCN_TO_TIMESTAMP': {
        if (args[0] == null) throw oracleFailure(ORACLE_ERRORS.ORA_01405);
        const instant = this.host.timeOfScn?.(Number(args[0])) ?? null;
        if (instant === null) throw withinPublicFunction('SCN_TO_TIMESTAMP', ORACLE_ERRORS.ORA_08181);
        return wallTimestampOf(instant, this.host.serverZone());
      }
      case 'TO_CHAR': {
        if (args[0] == null) return null;
        if (typeof args[0] === 'number') {
          const locale = this.numberLocale(args[2]);
          return args[1] != null ? formatNumberModel(args[0], String(args[1]), locale) : numberText(args[0], locale);
        }
        if (args[1] != null && isCharacterType(this.host.expressionType(expr.args[0], columns))) {
          const number = Number(args[0]);
          if (Number.isNaN(number)) this.atArgument(expr, 0, () => { throw oracleFailure(ORACLE_ERRORS.ORA_01722); });
          return formatNumberModel(number, String(args[1]), this.numberLocale(args[2]));
        }
        const d = this.wallDate(args[0]);
        if (d) {
          const locale = this.dateLocale(expr, args[2]);
          if (args[1] != null) {
            return this.atArgument(expr, 1, () => renderDateFormat(d, String(args[1]), 'timestamp', { fraction: fractionTextOf(args[0]), zone: zoneTextOf(args[0]), ...locale }));
          }
          return this.shownDateTime(d, args[0], this.host.expressionType(expr.args[0], columns), locale);
        }
        return String(args[0]);
      }
      case 'NLSSORT': {
        if (args[0] == null) return null;
        const session = this.host.getContext().session as { nls?: NlsSettings } | undefined;
        const sortName = args[1] != null ? sortNameWith(String(args[1])) : session?.nls?.get('NLS_SORT') ?? 'BINARY';
        const text = implicitCharacterText(args[0]);
        return text === '' ? null : rawCell(collationFor(sortName)?.sortKeyHex(text) ?? binarySortKeyHex(text));
      }
      case 'TO_BINARY_DOUBLE':
      case 'TO_BINARY_FLOAT': {
        if (args[0] == null) return null;
        const target = name === 'TO_BINARY_FLOAT' ? 'BINARY_FLOAT' : 'BINARY_DOUBLE';
        if (typeof args[0] === 'number') return toBinaryFloating(args[0], target);
        const text = String(args[0]);
        if (args[1] != null) return toBinaryFloating(this.atArgument(expr, 0, () => parseNumberModel(text, String(args[1]), this.numberLocale(args[2]))), target);
        const converted = parseBinaryFloating(text, target);
        if (converted === undefined) return this.atArgument(expr, 0, () => { throw invalidNumber(); });
        return converted;
      }
      case 'TO_NUMBER': {
        if (args[0] == null) return null;
        if (floating !== null) return this.atFunction(expr, () => binaryFloatingAsNumber(args[0] as number));
        const locale = this.numberLocale(args[2]);
        if (args[1] != null) return this.atArgument(expr, 0, () => parseNumberModel(String(args[0]), String(args[1]), locale));
        const text = String(args[0]);
        if (locale.decimal !== '.' && text.includes('.')) throw new OracleError(1722, 'invalid number');
        const n = Number(locale.decimal === '.' ? args[0] : text.replace(locale.decimal, '.'));
        if (isNaN(n)) return this.atArgument(expr, 0, () => { throw invalidNumber(); });
        return n;
      }
      case 'TO_DATE': {
        if (args[0] == null || args[0] === '') return null;
        const session = this.host.getContext().session as { nlsDateFormat?: string } | undefined;
        const format = args[1] != null
          ? this.atArgument(expr, 1, () => tokenizeDateInputFormat(String(args[1])))
          : tokenizeDateInputFormat(session?.nlsDateFormat ?? 'DD-MON-RR');
        const locale = this.dateLocale(expr, args[2]);
        return this.atArgument(expr, 0, () => parseDateText(String(args[0]), format, locale));
      }

      // System functions
      case 'SYS_CONTEXT': {
        if (args[0] == null || args[1] == null || (args.length > 2 && args[2] == null)) return null;
        const value = this.sysContextValue(String(args[0]).toUpperCase(), String(args[1]).toUpperCase());
        if (value == null) return null;
        const requested = args.length > 2 ? Math.trunc(Number(args[2])) : SYS_CONTEXT_DEFAULT_LENGTH;
        const length = requested >= 1 && requested <= SYS_CONTEXT_MAX_LENGTH ? requested : SYS_CONTEXT_DEFAULT_LENGTH;
        return this.registry.resolve('SUBSTRB')!([String(value), 1, length], this.functionContext());
      }
      case 'USERENV': {
        const param = args[0] != null ? String(args[0]).toUpperCase() : '';
        if (!userenvFunctionAccepts(param)) this.atArgument(expr, 0, () => { throw oracleFailure(ORACLE_ERRORS.ORA_02003); });
        if (param === 'ENTRYID') return USERENV_ENTRY_ID;
        const value = this.sysContextValue('USERENV', param);
        if (value == null) return null;
        return userenvFunctionReturnsNumber(param) ? Number(value) : String(value);
      }

      // DBMS_RANDOM package
      case 'VALUE': {
        if (expr.schema?.toUpperCase() === 'DBMS_RANDOM') {
          if (args.length === 0) return Math.random();
          if (args.length >= 2) {
            const low = Number(args[0]);
            const high = Number(args[1]);
            return low + Math.random() * (high - low);
          }
          return Math.random();
        }
        return null;
      }
      case 'STRING': {
        if (expr.schema?.toUpperCase() === 'DBMS_RANDOM') {
          const opt = args.length > 0 ? String(args[0]).toUpperCase() : 'U';
          const len = args.length > 1 ? Number(args[1]) : 20;
          let chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
          if (opt === 'L') chars = 'abcdefghijklmnopqrstuvwxyz';
          if (opt === 'A' || opt === 'X') chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
          if (opt === 'P') chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*';
          let result = '';
          for (let i = 0; i < len; i++) result += chars[Math.floor(Math.random() * chars.length)];
          return result;
        }
        return null;
      }
      case 'NORMAL': {
        if (expr.schema?.toUpperCase() === 'DBMS_RANDOM') {
          // Box-Muller transform for normal distribution
          const u1 = Math.random();
          const u2 = Math.random();
          return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
        }
        return null;
      }

      case 'LOCAL_TRANSACTION_ID': {
        if (expr.schema?.toUpperCase() !== 'DBMS_TRANSACTION') return null;
        const txId = this.host.activeTransactionId?.() ?? null;
        if (txId === null) return null;
        const { usn, slot, sqn } = transactionXid(txId);
        return `${usn}.${slot}.${sqn}`;
      }

      case 'GET_SYSTEM_CHANGE_NUMBER': {
        if (expr.schema?.toUpperCase() === 'DBMS_FLASHBACK') return this.host.currentScn();
        return null;
      }

      // DBMS_UTILITY functions
      case 'GET_TIME': {
        if (expr.schema?.toUpperCase() === 'DBMS_UTILITY') return hostNowMs() % 2147483647;
        return null;
      }
      case 'FORMAT_ERROR_BACKTRACE': {
        if (expr.schema?.toUpperCase() === 'DBMS_UTILITY') return '';
        return null;
      }
      case 'FORMAT_ERROR_STACK': {
        if (expr.schema?.toUpperCase() === 'DBMS_UTILITY') return '';
        return null;
      }

      case 'GET_DDL':
      case 'GET_DEPENDENT_DDL':
      case 'GET_GRANTED_DDL':
        return expr.schema?.toUpperCase() === 'DBMS_METADATA' ? this.host.metadataFunction(name, args) : null;

      // DBMS_STATS procedures (as stubs)
      case 'GATHER_TABLE_STATS':
      case 'GATHER_SCHEMA_STATS': {
        if (expr.schema?.toUpperCase() === 'DBMS_STATS') return null;
        return this.resolveNonBuiltin(name, args);
      }

      case 'BFILENAME': {
        if (args[0] == null || args[1] == null) return null;
        return `BFILE:${String(args[0]).toUpperCase()}/${String(args[1])}`;
      }

      // DBMS_LOB functions
      case 'GETLENGTH': {
        if (expr.schema?.toUpperCase() === 'DBMS_LOB') {
          const loc = parseBfileLocator(args[0]);
          if (loc) {
            const content = this.host.readBfile?.(loc.dir, loc.file) ?? null;
            return content === null ? null : content.length;
          }
          return args[0] != null ? (args[0] instanceof RawValue ? String(args[0]).length / 2 : String(args[0]).length) : null;
        }
        return null;
      }

      case 'ISOPEN': {
        if (expr.schema?.toUpperCase() === 'DBMS_LOB') return args[0] == null ? null : 0;
        return this.resolveNonBuiltin(name, args);
      }

      case 'FILEEXISTS': {
        if (expr.schema?.toUpperCase() === 'DBMS_LOB') {
          const loc = parseBfileLocator(args[0]);
          if (!loc) return 0;
          return (this.host.readBfile?.(loc.dir, loc.file) ?? null) !== null ? 1 : 0;
        }
        return null;
      }

      // UTL_FILE is a PL/SQL-only package (file handles cannot cross into
      // SQL): it is served by UtlFileEngine through the PL/SQL interpreter,
      // not here. A UTL_FILE.* reference inside SQL is an invalid identifier
      // (handled by the default case → ORA-00904), exactly like real Oracle.

      // COUNT(*) and other aggregates return a single value for a column evaluation context
      // Real aggregation is handled at the query level — here we just return the scalar value
      case 'COUNT': return args.length === 0 || (expr.args[0] && expr.args[0].type === 'Star') ? 1 : (args[0] != null ? 1 : 0);
      case 'SUM': case 'AVG': case 'MIN': case 'MAX': return args[0] ?? null;

      default: {
        const shared = qualifier ? undefined : this.registry.resolve(name);
        if (shared !== undefined) return shared(args, this.functionContext());
        return this.resolveNonBuiltin(qualifier ? `${qualifier}.${name}` : name, args, expr, columns);
      }
    }
  }

  private readonly registry = createDefaultSqlFunctionRegistry();

  private sysContextValue(namespace: string, param: string): CellValue {
    if (namespace !== 'USERENV') return this.host.applicationContextValue?.(namespace, param) ?? null;
    const session = this.host.getContext().session as { userenv?: (p: string) => unknown } | undefined;
    if (session?.userenv) {
      const owner = USERENV_ACCOUNT_IDS[param];
      if (owner !== undefined) {
        const account = session.userenv(owner);
        return account == null ? null : this.host.userId?.(String(account)) ?? null;
      }
      const value = session.userenv(param);
      return value === undefined ? null : value as CellValue;
    }
    if (param === 'SESSION_USER' || param === 'CURRENT_USER') return this.host.getContext().currentUser;
    if (param === 'CURRENT_SCHEMA') return this.host.getContext().currentSchema;
    return null;
  }

  private functionContext(): SqlFunctionContext {
    const context = this.host.getContext();
    const sessionUser = (context.session as { sessionUser?: string } | undefined)?.sessionUser ?? context.currentUser;
    return {
      sessionUser,
      currentSchema: context.currentSchema,
      compare: (a, b) => this.host.compareValues(a, b),
      coerceDate: value => this.wallDate(value as CellValue),
      clockText: () => this.host.clockText(),
      formatDate,
      userId: () => this.host.userId?.(sessionUser) ?? null,
      metadataFunction: (name, args) => this.host.metadataFunction(name, args),
      schemaExists: name => this.host.schemaExists(name),
      objectVisible: (qualifier, name) => this.host.objectVisible(qualifier, name),
      sysGuid: () => this.host.sysGuid(),
      callOut: () => this.host.callOut?.(),
    };
  }

  /**
   * Not a builtin: try user-defined stored functions (incl. package
   * members) before concluding ORA-00904 like real Oracle.
   */
  private typedMoment(value: CellValue, argument: Expression | undefined, columns: StorageColMeta[]): CellValue {
    if (argument === undefined || !(value instanceof Date || isFullCellText(value))) return value;
    const kind = dateTimeKindOf(this.host.expressionType(argument, columns)?.name ?? '');
    return kind === null ? value : DateTimeValue.ofCell(this.wallDate(value) ?? value, kind) ?? value;
  }

  private resolveNonBuiltin(fullName: string, args: CellValue[], call?: FunctionCallExpr, columns: StorageColMeta[] = []): CellValue {
    const given = call === undefined ? args : args.map((value, index) => this.typedMoment(value, call.args[index], columns));
    const constructed = this.host.constructType?.(fullName, given, call);
    if (constructed !== undefined) return constructed;
    let bridged: ReturnType<NonNullable<typeof this.host.callStoredFunction>> | undefined;
    const named = call?.argNames?.findIndex(name => name !== null) ?? -1;
    if (named >= 0 && call!.argNames!.slice(named).includes(null)) throw oracleFailureAt(call!.position.offset, ORACLE_ERRORS.ORA_06553_POSITIONAL);
    try {
      bridged = this.host.callStoredFunction?.(fullName, given, call?.argNames);
    } catch (failure) {
      if (failure instanceof PlsqlException && call !== undefined) failure.callPosition = call.position.offset;
      const textual = call === undefined ? -1 : args.findIndex(value => typeof value === 'string');
      if (failure instanceof OracleError && failure.position === undefined && oracleErrorCode(failure.message) === 1722 && textual >= 0) throw new OracleError(1722, failure.message.replace(/^ORA-\d+: /, ''), call!.args[textual].position.offset);
      throw failure;
    }
    if (bridged?.handled) return bridged.value;
    throw new OracleError(904, `${fullName.split(".").map(part => `"${part}"`).join(".")}: invalid identifier`);
  }

  private evaluateDecode(args: CellValue[]): CellValue {
    if (args.length < 3) return null;
    const expr = args[0];
    for (let i = 1; i + 1 < args.length; i += 2) {
      if (this.host.compareValues(expr, args[i]) === 0) return args[i + 1];
    }
    // Default (odd number of remaining args)
    return args.length % 2 === 0 ? args[args.length - 1] : null;
  }
}
