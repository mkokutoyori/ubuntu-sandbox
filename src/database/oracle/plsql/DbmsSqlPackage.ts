import type { ColumnDataType } from '../../engine/catalog/DataType';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import { roundNumber } from '../functions/numericFunctions';
import { columnDescription, DESCRIPTION_NAME_LIMIT } from './dynamicColumnDescription';
import type { CallArg, TypeRef } from './PlsqlAst';
import { refusal, type ColumnDefinition, type DynamicSqlCursors, type StatementRunner } from './DynamicSqlCursors';
import { PlsqlCollection, PlsqlRecord, type CursorRuntime, type PlsqlValue, type Scalar } from './PlsqlValue';
import { PlsqlException, backtraceLine } from './PlsqlException';

export interface DynamicSqlCallSite {
  evaluate(argument: CallArg): PlsqlValue;
  assign(argument: CallArg, value: PlsqlValue): void;
  typeOf(argument: CallArg): TypeRef | null;
  cursorOf(argument: CallArg): CursorRuntime | null;
  text(value: PlsqlValue): string;
  asException(failure: unknown): PlsqlException;
  returnResult(cursor: CursorRuntime): void;
  readonly runner: StatementRunner;
}

export type DynamicSqlOutcome = { readonly handled: false } | { readonly handled: true; readonly value: PlsqlValue };

const UNIT = 'SYS.DBMS_SQL';

export const DBMS_SQL_CONSTANTS: Readonly<Record<string, number>> = {
  V6: 0, NATIVE: 1, V7: 2, FOREIGN_SYNTAX: 4294967295,
  VARCHAR2_TYPE: 1, NUMBER_TYPE: 2, LONG_TYPE: 8, ROWID_TYPE: 11, DATE_TYPE: 12, RAW_TYPE: 23, LONG_RAW_TYPE: 24, CHAR_TYPE: 96,
  BINARY_FLOAT_TYPE: 100, BINARY_DOUBLE_TYPE: 101, BINARY_BOUBLE_TYPE: 101, MLSLABEL_TYPE: 106, USER_DEFINED_TYPE: 109, REF_TYPE: 111,
  CLOB_TYPE: 112, BLOB_TYPE: 113, BFILE_TYPE: 114, TIMESTAMP_TYPE: 180, TIMESTAMP_WITH_TZ_TYPE: 181, INTERVAL_YEAR_TO_MONTH_TYPE: 182,
  INTERVAL_DAY_TO_SECOND_TYPE: 183, UROWID_TYPE: 208, TIMESTAMP_WITH_LOCAL_TZ_TYPE: 231,
};

interface FamilyLines { readonly bind: number; readonly define: number; readonly column: number; readonly variable: number }

const FAMILIES: Readonly<Record<string, FamilyLines>> = {
  NUMBER: { bind: 1414, define: 1596, column: 1744, variable: 1922 },
  VARCHAR2: { bind: 1420, define: 1603, column: 1750, variable: 1928 },
  DATE: { bind: 1432, define: 1609, column: 1755, variable: 1934 },
  TIMESTAMP: { bind: 2323, define: 2329, column: 2335, variable: 2341 },
  TIMESTAMP_TZ: { bind: 2438, define: 2444, column: 2450, variable: 2456 },
  CLOB: { bind: 1448, define: 1626, column: 1771, variable: 1951 },
  BLOB: { bind: 1442, define: 1620, column: 1765, variable: 1945 },
  BINARY_FLOAT: { bind: 2669, define: 2675, column: 2681, variable: 2687 },
  BINARY_DOUBLE: { bind: 2726, define: 2732, column: 2738, variable: 2744 },
  INTERVAL_DS: { bind: 2612, define: 2618, column: 2624, variable: 2630 },
  INTERVAL_YM: { bind: 2556, define: 2562, column: 2568, variable: 2574 },
  UROWID: { bind: 2205, define: 2211, column: 2217, variable: 2223 },
};
const CHAR_LINES: FamilyLines = { bind: 1468, define: 1650, column: 1792, variable: 1973 };
const RAW_LINES: FamilyLines = { bind: 1480, define: 1657, column: 1798, variable: 1979 };
const SIZED_VARCHAR2_BIND = 1427;

const TABLE_ROUTINES: Readonly<Record<string, FamilyLines & { readonly boundedBind: number }>> = {
  NUMBER: { bind: 1498, boundedBind: 1517, define: 1670, column: 1876, variable: 1991 },
  VARCHAR2: { bind: 1504, boundedBind: 1524, define: 1677, column: 1882, variable: 1997 },
  DATE: { bind: 1510, boundedBind: 1531, define: 1684, column: 1888, variable: 2003 },
};

const LINES = {
  open: 1098, openWithLevel: 1105, isOpen: 1118, close: 1127, parse: 1134, parseClob: 1199, parseTable: 1268, parseShortTable: 1342,
  execute: 1721, fetch: 1726, executeAndFetch: 1733, exactFetch: 1735, fetchAfterExecute: 1737, toRefCursor: 2782, toCursorNumber: 2789, returnResult: 2824,
} as const;
const DESCRIBE_LINES: Readonly<Record<string, number>> = { DESCRIBE_COLUMNS: 2082, DESCRIBE_COLUMNS2: 2115, DESCRIBE_COLUMNS3: 2144 };
const NAME_COPY_OFFSET = 2;
const TABLE_ELEMENT_MISSING: Readonly<Record<string, number>> = { parseTable: 1044, parseShortTable: 1073 };

const CURSOR = 'C';
const PARAMETERS: ReadonlyMap<string, readonly (readonly string[])[]> = new Map(Object.entries({
  OPEN_CURSOR: [['SECURITY_LEVEL'], ['TREAT_AS_CLIENT_FOR_RESULTS']],
  IS_OPEN: [[CURSOR]],
  CLOSE_CURSOR: [[CURSOR]],
  PARSE: [[CURSOR, 'STATEMENT', 'LANGUAGE_FLAG'], [CURSOR, 'STATEMENT', 'LB', 'UB', 'LFFLG', 'LANGUAGE_FLAG']],
  BIND_VARIABLE: [[CURSOR, 'NAME', 'VALUE', 'OUT_VALUE_SIZE']],
  BIND_VARIABLE_CHAR: [[CURSOR, 'NAME', 'VALUE', 'OUT_VALUE_SIZE']],
  BIND_VARIABLE_RAW: [[CURSOR, 'NAME', 'VALUE', 'OUT_VALUE_SIZE']],
  BIND_ARRAY: [[CURSOR, 'NAME', 'TABLE', 'INDEX1', 'INDEX2']],
  DEFINE_COLUMN: [[CURSOR, 'POSITION', 'COLUMN', 'COLUMN_SIZE']],
  DEFINE_COLUMN_CHAR: [[CURSOR, 'POSITION', 'COLUMN', 'COLUMN_SIZE']],
  DEFINE_COLUMN_RAW: [[CURSOR, 'POSITION', 'COLUMN', 'COLUMN_SIZE']],
  DEFINE_ARRAY: [[CURSOR, 'POSITION', 'TABLE', 'CNT', 'LOWER_BOUND']],
  EXECUTE: [[CURSOR]],
  FETCH_ROWS: [[CURSOR]],
  EXECUTE_AND_FETCH: [[CURSOR, 'EXACT']],
  COLUMN_VALUE: [[CURSOR, 'POSITION', 'VALUE', 'COLUMN_ERROR', 'ACTUAL_LENGTH']],
  COLUMN_VALUE_CHAR: [[CURSOR, 'POSITION', 'VALUE', 'COLUMN_ERROR', 'ACTUAL_LENGTH']],
  COLUMN_VALUE_RAW: [[CURSOR, 'POSITION', 'VALUE', 'COLUMN_ERROR', 'ACTUAL_LENGTH']],
  VARIABLE_VALUE: [[CURSOR, 'NAME', 'VALUE']],
  VARIABLE_VALUE_CHAR: [[CURSOR, 'NAME', 'VALUE']],
  VARIABLE_VALUE_RAW: [[CURSOR, 'NAME', 'VALUE']],
  DESCRIBE_COLUMNS: [[CURSOR, 'COL_CNT', 'DESC_T']],
  DESCRIBE_COLUMNS2: [[CURSOR, 'COL_CNT', 'DESC_T']],
  DESCRIBE_COLUMNS3: [[CURSOR, 'COL_CNT', 'DESC_T']],
  LAST_ERROR_POSITION: [[]],
  LAST_ROW_COUNT: [[]],
  LAST_SQL_FUNCTION_CODE: [[]],
  LAST_ROW_ID: [[]],
  TO_REFCURSOR: [['CURSOR_NUMBER']],
  TO_CURSOR_NUMBER: [['RC']],
  RETURN_RESULT: [['RC', 'TO_CLIENT']],
}));

const REQUIRED: Readonly<Record<string, number>> = {
  OPEN_CURSOR: 0, PARSE: 3, BIND_VARIABLE: 3, BIND_VARIABLE_CHAR: 3, BIND_VARIABLE_RAW: 3, BIND_ARRAY: 3, DEFINE_COLUMN: 3, DEFINE_COLUMN_CHAR: 4,
  DEFINE_COLUMN_RAW: 4, DEFINE_ARRAY: 5, EXECUTE_AND_FETCH: 1, COLUMN_VALUE: 3, COLUMN_VALUE_CHAR: 3, COLUMN_VALUE_RAW: 3, RETURN_RESULT: 1,
};

const TYPE_NAMES = [
  'VARCHAR2A', 'VARCHAR2S', 'DESC_REC', 'DESC_TAB', 'DESC_REC2', 'DESC_TAB2', 'DESC_REC3', 'DESC_TAB3', 'DESC_REC4', 'DESC_TAB4', 'NUMBER_TABLE',
  'VARCHAR2_TABLE', 'DATE_TABLE', 'BLOB_TABLE', 'CLOB_TABLE', 'BFILE_TABLE', 'BINARY_FLOAT_TABLE', 'BINARY_DOUBLE_TABLE', 'INCONSISTENT_TYPE',
];

const UNSET_ROWID = 'A'.repeat(18);
const CALLABLE_FROM_SQL: ReadonlySet<string> = new Set(['OPEN_CURSOR', 'EXECUTE', 'FETCH_ROWS', 'EXECUTE_AND_FETCH', 'LAST_ERROR_POSITION', 'LAST_ROW_COUNT', 'LAST_ROW_ID', 'LAST_SQL_FUNCTION_CODE']);

export const isDynamicSqlFunction = (name: string): boolean => {
  const member = /^(?:SYS\.)?DBMS_SQL\.(\w+)$/i.exec(name)?.[1].toUpperCase();
  return member !== undefined && (CALLABLE_FROM_SQL.has(member) || DBMS_SQL_CONSTANTS[member] !== undefined);
};

export const DBMS_SQL_MEMBERS: ReadonlySet<string> = new Set([...PARAMETERS.keys(), ...Object.keys(DBMS_SQL_CONSTANTS), ...TYPE_NAMES]);

function familyOfTypeName(name: string): string {
  const type = name.toUpperCase();
  if (/^TIMESTAMP\b.*\bTIME ZONE$/.test(type) || type === 'TIMESTAMP_TZ_UNCONSTRAINED') return 'TIMESTAMP_TZ';
  if (type.startsWith('TIMESTAMP')) return 'TIMESTAMP';
  if (type.startsWith('INTERVAL DAY')) return 'INTERVAL_DS';
  if (type.startsWith('INTERVAL')) return 'INTERVAL_YM';
  if (/CHAR|^STRING$|^LONG$|^RAW$|^ROWID$/.test(type)) return 'VARCHAR2';
  if (type === 'NCLOB') return 'CLOB';
  return FAMILIES[type] === undefined ? 'NUMBER' : type;
}

function familyOfValue(value: PlsqlValue): string {
  if (value instanceof Date) return 'DATE';
  return typeof value === 'number' ? 'NUMBER' : 'VARCHAR2';
}

const elementFamily = (typeName: string): string => (/VARCHAR2|CHAR/i.test(typeName) ? 'VARCHAR2' : /DATE/i.test(typeName) ? 'DATE' : 'NUMBER');

export class DbmsSqlPackage {
  constructor(private readonly cursors: DynamicSqlCursors, private readonly site: DynamicSqlCallSite) {}

  call(member: string, args: readonly CallArg[]): DynamicSqlOutcome {
    if (args.length === 0 && DBMS_SQL_CONSTANTS[member] !== undefined) return done(DBMS_SQL_CONSTANTS[member]);
    const forms = PARAMETERS.get(member);
    if (forms === undefined) throw new PlsqlException('USER_DEFINED', 6550, oracleError(ORACLE_ERRORS.PLS_00302, member));
    const parameters = forms.find(form => args.length <= form.length && args.every(arg => arg.name === null || form.includes(arg.name.toUpperCase())));
    const required = REQUIRED[member] ?? parameters?.length ?? 0;
    if (parameters === undefined || args.length < required || (member === 'PARSE' && args.length > 3 && args.length < 6)) {
      const wrong = new PlsqlException('USER_DEFINED', 6550, oracleError(ORACLE_ERRORS.PLS_00306, member));
      wrong.culprit = `DBMS_SQL.${member}`;
      throw wrong;
    }
    return this.routine(member, new Arguments(parameters, args, this.site));
  }

  private routine(member: string, given: Arguments): DynamicSqlOutcome {
    const { cursors, site } = this;
    switch (member) {
      case 'OPEN_CURSOR': return done(this.at(given.has('SECURITY_LEVEL') ? LINES.openWithLevel : LINES.open, () => cursors.open()));
      case 'IS_OPEN': return done(this.at(LINES.isOpen, () => cursors.isOpen(given.number(CURSOR))));
      case 'CLOSE_CURSOR':
        this.at(LINES.close, () => cursors.close(given.number(CURSOR)));
        given.assign(CURSOR, null);
        return done();
      case 'PARSE': this.parse(given); return done();
      case 'EXECUTE': return done(this.at(LINES.execute, () => cursors.execute(given.number(CURSOR), site.runner)));
      case 'FETCH_ROWS': return done(this.at(LINES.fetch, () => cursors.fetch(given.number(CURSOR))));
      case 'EXECUTE_AND_FETCH': return done(this.executeAndFetch(given));
      case 'BIND_VARIABLE': case 'BIND_VARIABLE_CHAR': case 'BIND_VARIABLE_RAW': this.bindVariable(member, given); return done();
      case 'BIND_ARRAY': this.bindArray(given); return done();
      case 'DEFINE_COLUMN': case 'DEFINE_COLUMN_CHAR': case 'DEFINE_COLUMN_RAW': this.defineColumn(member, given); return done();
      case 'DEFINE_ARRAY': this.defineArray(given); return done();
      case 'COLUMN_VALUE': case 'COLUMN_VALUE_CHAR': case 'COLUMN_VALUE_RAW': this.columnValue(member, given); return done();
      case 'VARIABLE_VALUE': case 'VARIABLE_VALUE_CHAR': case 'VARIABLE_VALUE_RAW': this.variableValue(member, given); return done();
      case 'DESCRIBE_COLUMNS': case 'DESCRIBE_COLUMNS2': case 'DESCRIBE_COLUMNS3': this.describe(member, given); return done();
      case 'LAST_ERROR_POSITION': return done(cursors.lastErrorPosition);
      case 'LAST_ROW_ID': return done(UNSET_ROWID);
      case 'LAST_ROW_COUNT': return done(cursors.lastRowCount);
      case 'LAST_SQL_FUNCTION_CODE': return done(cursors.lastFunctionCode);
      case 'TO_REFCURSOR': {
        const runtime = this.at(LINES.toRefCursor, () => cursors.detach(given.number('CURSOR_NUMBER')));
        given.assign('CURSOR_NUMBER', null);
        return done(runtime as unknown as PlsqlValue);
      }
      case 'TO_CURSOR_NUMBER': return done(this.toCursorNumber(given));
      case 'RETURN_RESULT': this.returnResult(given); return done();
      default: return { handled: false };
    }
  }

  private parse(given: Arguments): void {
    const statement = given.value('STATEMENT');
    if (!(statement instanceof PlsqlCollection)) {
      const line = familyOfTypeName(given.type('STATEMENT')?.name ?? 'VARCHAR2') === 'CLOB' ? LINES.parseClob : LINES.parse;
      this.at(line, () => this.cursors.parse(given.number(CURSOR), statement === null ? '' : String(statement)));
      return;
    }
    const routine = /VARCHAR2S$/i.test(statement.typeName) ? 'parseShortTable' : 'parseTable';
    const separator = given.value('LFFLG') === true ? '\n' : '';
    const text = this.at(LINES[routine], () => {
      let assembled = '';
      for (let index = given.number('LB') ?? 1; index <= (given.number('UB') ?? 0); index++) {
        if (!statement.exists(index)) throw this.framed(refusal(ORACLE_ERRORS.ORA_01403), TABLE_ELEMENT_MISSING[routine]);
        assembled += `${statement.entries.get(index) ?? ''}${separator}`;
      }
      return assembled;
    });
    this.at(LINES[routine], () => this.cursors.parse(given.number(CURSOR), text));
  }

  private executeAndFetch(given: Arguments): number {
    const exact = given.value('EXACT') === true;
    this.at(LINES.executeAndFetch, () => this.cursors.requireAccess());
    const fetched = this.at(exact ? LINES.exactFetch : LINES.fetchAfterExecute, () => {
      const rows = this.cursors.executeAndFetch(given.number(CURSOR), exact, this.site.runner);
      this.checkConversions(given.number(CURSOR), rows);
      return rows;
    });
    return fetched;
  }

  private checkConversions(id: number | null, rows: number): void {
    if (rows === 0) return;
    this.cursors.columnsOf(id).forEach((_, index) => {
      let fetched;
      try { fetched = this.cursors.fetchedColumn(id, index + 1); } catch { return; }
      fetched.values.forEach(value => this.converted(value, fetched.definition));
    });
  }

  private bindVariable(member: string, given: Arguments): void {
    const value = given.value('VALUE');
    const type = given.type('VALUE');
    const family = member === 'BIND_VARIABLE' ? this.familyOf(type, value) : 'VARCHAR2';
    const lines = member === 'BIND_VARIABLE_CHAR' ? CHAR_LINES : member === 'BIND_VARIABLE_RAW' ? RAW_LINES : FAMILIES[family];
    const line = member === 'BIND_VARIABLE' && family === 'VARCHAR2' && given.has('OUT_VALUE_SIZE') ? SIZED_VARCHAR2_BIND : lines.bind;
    this.at(line, () => this.cursors.bind(given.number(CURSOR), given.text('NAME'), { family, type: type?.name ?? family, value, range: null }));
  }

  private bindArray(given: Arguments): void {
    const table = given.value('TABLE');
    const family = elementFamily(given.type('TABLE')?.name ?? '');
    const bounded = given.has('INDEX1');
    const range = bounded ? [given.number('INDEX1') ?? 1, given.number('INDEX2') ?? 0] as const : null;
    const value = table instanceof PlsqlCollection ? table.clone() : table;
    this.at(bounded ? TABLE_ROUTINES[family].boundedBind : TABLE_ROUTINES[family].bind,
      () => this.cursors.bind(given.number(CURSOR), given.text('NAME'), { family, type: family, value, range }));
  }

  private defineColumn(member: string, given: Arguments): void {
    const size = given.has('COLUMN_SIZE') ? given.number('COLUMN_SIZE') : null;
    const type = given.type('COLUMN');
    const family = member === 'DEFINE_COLUMN_CHAR' ? 'CHAR' : member === 'DEFINE_COLUMN_RAW' ? 'RAW' : size !== null ? 'VARCHAR2' : this.familyOf(type, given.value('COLUMN'));
    const lines = family === 'CHAR' ? CHAR_LINES : family === 'RAW' ? RAW_LINES : FAMILIES[family];
    this.at(lines.define, () => this.cursors.define(given.number(CURSOR), given.number('POSITION') ?? 0, { family, size, batch: null }));
  }

  private defineArray(given: Arguments): void {
    const family = elementFamily(given.type('TABLE')?.name ?? '');
    const batch = { count: given.number('CNT') ?? 1, lower: given.number('LOWER_BOUND') ?? 1 };
    this.at(TABLE_ROUTINES[family].define, () => this.cursors.define(given.number(CURSOR), given.number('POSITION') ?? 0, { family, size: null, batch }));
  }

  private columnValue(member: string, given: Arguments): void {
    const current = given.value('VALUE');
    const type = given.type('VALUE');
    if (current instanceof PlsqlCollection) {
      const family = elementFamily(type?.name ?? '');
      const fetched = this.at(TABLE_ROUTINES[family].column, () => this.fetchedAs(given, family));
      const collection = current.clone();
      const first = (fetched.definition.batch?.lower ?? 1) + fetched.before;
      fetched.values.forEach((value, index) => collection.entries.set(first + index, this.converted(value, fetched.definition)));
      given.assign('VALUE', collection);
      return;
    }
    const family = member === 'COLUMN_VALUE_CHAR' ? 'CHAR' : member === 'COLUMN_VALUE_RAW' ? 'RAW' : this.familyOf(type, current);
    const lines = family === 'CHAR' ? CHAR_LINES : family === 'RAW' ? RAW_LINES : FAMILIES[family];
    const value = this.at(lines.column, () => {
      const fetched = this.fetchedAs(given, family);
      return this.converted(fetched.values[0] ?? null, fetched.definition);
    });
    given.assign('VALUE', family === 'CHAR' && value !== null ? String(value).padEnd(type?.args[0] ?? 0) : value);
    if (given.has('COLUMN_ERROR')) given.assign('COLUMN_ERROR', 0);
    if (given.has('ACTUAL_LENGTH')) given.assign('ACTUAL_LENGTH', value === null ? 0 : this.site.text(value).length);
  }

  private fetchedAs(given: Arguments, family: string): ReturnType<DynamicSqlCursors['fetchedColumn']> {
    const fetched = this.cursors.fetchedColumn(given.number(CURSOR), given.number('POSITION') ?? 0);
    if (fetched.definition.family !== family) throw refusal(ORACLE_ERRORS.ORA_06562);
    return fetched;
  }

  private converted(value: Scalar, definition: ColumnDefinition): Scalar {
    if (value === null) return null;
    if (definition.family === 'NUMBER') {
      const number = typeof value === 'number' ? value : Number(String(value).trim());
      if (Number.isNaN(number)) throw refusal(ORACLE_ERRORS.ORA_01722);
      return number;
    }
    if (definition.family !== 'VARCHAR2' && definition.family !== 'CHAR') return value;
    const text = this.site.text(value);
    if (definition.size === null || text.length <= definition.size) return text;
    if (typeof value !== 'number') return text.slice(0, definition.size);
    const decimals = definition.size - Math.trunc(value).toString().length - 1;
    return this.site.text(roundNumber(value, Math.max(0, decimals)));
  }

  private variableValue(member: string, given: Arguments): void {
    const current = given.value('VALUE');
    const table = current instanceof PlsqlCollection;
    const type = given.type('VALUE');
    const family = table ? elementFamily(type?.name ?? '') : member === 'VARIABLE_VALUE' ? this.familyOf(type, current) : 'VARCHAR2';
    const line = table ? TABLE_ROUTINES[family].variable : member === 'VARIABLE_VALUE_CHAR' ? CHAR_LINES.variable : member === 'VARIABLE_VALUE_RAW' ? RAW_LINES.variable : FAMILIES[family].variable;
    const bound = this.at(line, () => {
      const bind = this.cursors.bound(given.number(CURSOR), given.text('NAME'));
      if (bind.family !== family) throw refusal(ORACLE_ERRORS.ORA_06562);
      return bind.value;
    });
    given.assign('VALUE', bound);
  }

  private describe(member: string, given: Arguments): void {
    const line = DESCRIBE_LINES[member];
    const columns = this.at(line, () => this.cursors.columnsOf(given.number(CURSOR)));
    const table = new PlsqlCollection(given.type('DESC_T')?.name ?? 'DBMS_SQL.DESC_TAB', 'assoc');
    this.at(line + NAME_COPY_OFFSET, () => {
      columns.forEach((column, index) => {
        const name = column.alias ?? column.name;
        if (member === 'DESCRIBE_COLUMNS' && name.length > DESCRIPTION_NAME_LIMIT) throw refusal(oracleError(ORACLE_ERRORS.ORA_06502, ': character string buffer too small'));
        table.entries.set(index + 1, columnDescription(name, column.dataType as ColumnDataType, member === 'DESCRIBE_COLUMNS3', column.internalLength));
      });
    });
    given.assign('COL_CNT', columns.length);
    given.assign('DESC_T', table);
  }

  private toCursorNumber(given: Arguments): number {
    return this.at(LINES.toCursorNumber, () => {
      this.cursors.requireAccess();
      const runtime = given.cursor('RC');
      if (runtime === null || !runtime.isOpen) throw refusal(ORACLE_ERRORS.ORA_01001);
      const id = this.cursors.adopt(runtime);
      runtime.isOpen = false;
      return id;
    });
  }

  private returnResult(given: Arguments): void {
    this.at(LINES.returnResult, () => {
      const runtime = given.cursor('RC');
      if (runtime !== null) {
        this.at(LINES.toCursorNumber, () => this.cursors.requireAccess());
        if (!runtime.isOpen) throw refusal(ORACLE_ERRORS.ORA_01001);
        runtime.isOpen = false;
        this.site.returnResult(runtime);
        return;
      }
      this.site.returnResult(this.cursors.detach(given.number('RC')));
      given.assign('RC', null);
    });
  }

  private familyOf(type: TypeRef | null, value: PlsqlValue): string {
    if (type === null || (type.anchored !== undefined && type.name === '')) return familyOfValue(value);
    return familyOfTypeName(type.name);
  }

  private at<T>(line: number, run: () => T): T {
    try { return run(); } catch (failure) { throw this.framed(this.site.asException(failure), line); }
  }

  private framed(failure: PlsqlException, line: number): PlsqlException {
    failure.origin.push(backtraceLine(UNIT, line));
    return failure;
  }
}

function done(value: PlsqlValue = null): DynamicSqlOutcome {
  return { handled: true, value };
}

class Arguments {
  constructor(private readonly parameters: readonly string[], private readonly args: readonly CallArg[], private readonly site: DynamicSqlCallSite) {}

  private argument(name: string): CallArg | undefined {
    return this.args.find((candidate, index) => (candidate.name === null ? this.parameters[index] === name : candidate.name.toUpperCase() === name));
  }

  has(name: string): boolean { return this.argument(name) !== undefined; }

  value(name: string): PlsqlValue {
    const argument = this.argument(name);
    return argument === undefined ? null : this.site.evaluate(argument);
  }

  type(name: string): TypeRef | null {
    const argument = this.argument(name);
    return argument === undefined ? null : this.site.typeOf(argument);
  }

  cursor(name: string): CursorRuntime | null {
    const argument = this.argument(name);
    return argument === undefined ? null : this.site.cursorOf(argument);
  }

  number(name: string): number | null {
    const value = this.value(name);
    return value === null ? null : Number(value);
  }

  text(name: string): string {
    const value = this.value(name);
    return value === null ? '' : this.site.text(value);
  }

  assign(name: string, value: PlsqlValue): void {
    const argument = this.argument(name);
    if (argument !== undefined) this.site.assign(argument, value);
  }
}
