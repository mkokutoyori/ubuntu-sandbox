
import { combinedElements, containsElement, includesElements, sameElements, withoutRepeats, type MultisetOperation } from '../functions/Multiset';
import { asTypeInstance, type TypeInstance } from '../functions/TypeInstance';
import { XML_METHODS, xmlMethod, xmlRoutine } from '../xml/XmlFunctions';
import { blockCompilationMessage } from './blockCompilationMessage';
import { compileDynamicBlock, unterminatedBlock } from './index';
import { blockWithVariables, isPlaceholderVariable } from './placeholders';
import { builtinPackageConstant } from '../packages/BuiltinPackageConstants';
import { callDbmsSession } from '../packages/DbmsSessionPackage';
import { requestedSleep } from '../packages/SleepPackages';
import { callDbmsJob } from '../packages/DbmsJobPackage';
import { callDbmsSqltune } from '../packages/DbmsSqltunePackage';
import { callDbmsSpace } from '../packages/DbmsSpacePackage';
import { callSchedulerCalendar } from '../packages/SchedulerCalendarPackage';
import type {
  Block, Stmt, Expr, Declaration, TypeRef, CallArg, AssignTarget, SubprogramDecl,
  CursorDecl,
} from './PlsqlAst';
import { terminatorRefusal } from './dynamicTerminator';
import {
  Scope, Slot, PlsqlValue, PlsqlRecord, PlsqlCollection, Scalar, cloneValue,
  CursorRuntime, isCursorRuntime, ExitSignal, ContinueSignal, ReturnSignal, GotoSignal, PlsqlHost, type CollectionTypeDef,
} from './PlsqlValue';
import { PlsqlException, backtraceLine, isBacktraceLine, findPredefinedException, matchPredefinedException } from './PlsqlException';
import { parsePlsql, PlsqlParser } from './PlsqlParser';
import { ORACLE_ERRORS, oracleError, oracleMessageOfCode, sqlerrmOfCode, oracleErrorCode } from '../OracleConfig';
import { buildSubprogramSource, absoluteLineOf } from './unitSource';
import { UtlFilePackage } from './UtlFilePackage';
import { callNetworkPackage } from './UtlNetworkPackages';
import type { PackageCallSite, PackageOutcome } from './PackageArguments';
import { DbmsSqlPackage, type DynamicSqlOutcome } from './DbmsSqlPackage';
import { placeholdersOf, replacePlaceholders } from './placeholders';
import type { PackageRuntimeHandle } from './PackageUnit';
import { createDefaultSqlFunctionRegistry, EXTENDED_SQL_FUNCTION_NAMES, type SqlFunctionContext } from '../functions';
import { RawValue, rawCell } from '../functions/RawValue';
import { parseNumberModel } from '../functions/numberFormatModel';
import { moduloOf } from '../functions/exactDivision';
import { roundNumber, truncateNumber } from '../functions/numericFunctions';
import { likeRegExp } from '../functions/likePattern';
import { extractField } from '../functions/dateArithmetic';
import { coerceDateValue, formatDateValue } from '../functions/dateSupport';
import { extractIntervalField } from '../functions/intervalValue';
import { comparedIntervals } from '../functions/intervalValue';
import { combinedIntervals, dateTimeArithmetic, dateTimeKindOf, DateTimeValue, intervalOfType, isFullCellText, type DateTimeKind } from './DateTimeValue';
import type { CellValue } from '../../engine/storage/BaseStorage';
import { binaryFloatingTypeNamed, parseBinaryFloating, toBinaryFloating } from '../functions/binaryFloating';
import { quotedEnd, standaloneSqlNames, staticCursorText, type StaticCursor, type StaticSqlPiece } from './staticSqlText';

const COMPILATION_FAILURE = 6550;
const READS_OR_CHANGES_ROWS = /^\s*(?:SELECT|WITH|INSERT|UPDATE|DELETE|MERGE)\b/i;
const MAX_LOOP = 1_000_000;

const RETURNING_PLACEHOLDER_PREFIX = 'PLSQL_RETURN';

const RETURNING_PLACEHOLDER = new RegExp(`^${RETURNING_PLACEHOLDER_PREFIX}(\\d+)$`, 'i');

interface BoundStaticSql {
  readonly sql: string;
  readonly cursor: StaticCursor | undefined;
}

const DBMS_OUTPUT_ARITY: Readonly<Record<string, readonly number[]>> = { PUT_LINE: [1], PUT: [1], NEW_LINE: [0], ENABLE: [0, 1], DISABLE: [0], GET_LINE: [2], GET_LINES: [2] };

const VALUE_PRESERVING_SQL_BUILTINS = new Set([
  'NVL', 'NVL2', 'COALESCE', 'NULLIF', 'DECODE', 'GREATEST', 'LEAST',
]);

const TEXTUAL_SQL_BUILTINS = new Set([
  'UPPER', 'LOWER', 'INITCAP', 'LENGTH', 'SUBSTR', 'INSTR', 'LTRIM', 'RTRIM',
  'LPAD', 'RPAD', 'REPLACE', 'CONCAT', 'CHR', 'ASCII',
  'ABS', 'SIGN', 'SQRT', 'FLOOR', 'CEIL', 'POWER', 'MOD', 'REMAINDER',
]);

const SQL_KEYWORDS = new Set([
  'SELECT', 'FROM', 'WHERE', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE',
  'AND', 'OR', 'NOT', 'NULL', 'IS', 'IN', 'LIKE', 'BETWEEN', 'ORDER', 'BY', 'GROUP',
  'HAVING', 'JOIN', 'LEFT', 'RIGHT', 'INNER', 'OUTER', 'FULL', 'ON', 'AS', 'DISTINCT',
  'UNION', 'ALL', 'MERGE', 'USING', 'WHEN', 'THEN', 'ELSE', 'CASE', 'END', 'EXISTS',
  'ASC', 'DESC', 'COUNT', 'SUM', 'AVG', 'MIN', 'MAX', 'DUAL', 'COMMIT', 'ROLLBACK',
  'TRUE', 'FALSE', 'SYSDATE', 'CURRENT_TIMESTAMP', 'SYSTIMESTAMP', 'ROWNUM',
]);

const SIZED_TEXT = /^(?:N?VARCHAR2?|N?CHAR|STRING)$/;

const BULK_BIND_REFUSALS: ReadonlyArray<{ readonly suffix: string; readonly message: string }> = [
  { suffix: 'character string buffer too small', message: oracleError(ORACLE_ERRORS.ORA_06502, ': Bulk Bind: Truncated Bind') },
  { suffix: 'number precision too large', message: oracleError(ORACLE_ERRORS.ORA_06502, ': Bulk bind: Error in define') },
  { suffix: 'character to number conversion error', message: ORACLE_ERRORS.ORA_01722 },
];

const PLS_INTEGER_LIMIT = 2147483647;
const PLS_INTEGER_SUBTYPE_FLOOR: Readonly<Record<string, number>> = { POSITIVE: 1, POSITIVEN: 1, NATURAL: 0, NATURALN: 0 };

const UNHANDLED_USER_EXCEPTION = 'ORA-06510: PL/SQL: unhandled user-defined exception';
const USER_DEFINED_SQLCODE = 1;
const OPERAND_EXPECTED = /(?:[=<>+\-*/(,|]|\b(?:select|where|and|or|not|between|like|values|when|then|else|in|on|having|by))\s*$/i;
const NESTED_UNIT_FRAME = /^ORA-06512: at "/m;
const USER_DEFINED_SQLERRM = 'User-Defined Exception';

const WORDS_BEFORE_A_VALUE: ReadonlySet<string> = new Set([
  'ALL', 'ANY', 'BY', 'CASE', 'DATE', 'DISTINCT', 'ESCAPE', 'FIRST', 'INTERVAL', 'LIKEC', 'LIKE2', 'LIKE4', 'LIMIT', 'NEXT', 'OF', 'OFFSET', 'PRIOR', 'SCN', 'SOME',
  'TIMESTAMP', 'UNIQUE', 'WAIT', 'WITH',
]);
const STORED_SCN_FUNCTIONS: ReadonlySet<string> = new Set(['SCN_TO_TIMESTAMP', 'TIMESTAMP_TO_SCN']);
const CURSOR_ATTRIBUTES: ReadonlySet<string> = new Set(['ISOPEN', 'FOUND', 'NOTFOUND', 'ROWCOUNT']);
const FETCH_TIME_ERRORS: ReadonlySet<number> = new Set([1476, 1722]);

function invalidCursor(): PlsqlException {
  return new PlsqlException('INVALID_CURSOR', 1001, ORACLE_ERRORS.ORA_01001);
}

function closeCursor(cursor: CursorRuntime): void {
  cursor.isOpen = false;
  cursor.rows = null;
  cursor.position = -1;
}

function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quoted = false;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "'") quoted = !quoted;
    else if (quoted) continue;
    else if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === ',' && depth === 0) { parts.push(text.slice(start, i).trim()); start = i + 1; }
  }
  parts.push(text.slice(start).trim());
  return parts.filter(part => part.length > 0);
}

const firstCompilationError = (message: string): string => /^ORA-06550: [\s\S]*?(?=\nORA-06550: )/.exec(message)?.[0] ?? message;

function uninitializedComposite(): PlsqlException {
  const { name, errorCode, defaultMessage } = findPredefinedException('ACCESS_INTO_NULL')!;
  return new PlsqlException(name, errorCode, defaultMessage);
}

export class PlsqlInterpreter {
  private readonly openLobs = new Set<string>();
  private readonly columnListOffsets = new Map<string, ReadonlySet<number>>();
  private readonly standaloneNames = new Map<string, ReadonlySet<string>>();
  private readonly cursorTexts = new Map<string, string>();
  private readonly hostBindSlots = new Set<Slot>();
  private host: PlsqlHost;
  private readonly sqlFunctions = createDefaultSqlFunctionRegistry();
  private sqlcode = 0;
  private handled: { readonly failure: PlsqlException; readonly trace: readonly string[] } | null = null;
  private sqlerrm = 'ORA-0000: normal, successful completion';
  private sqlRowCount = 0;
  private sqlStatementExecuted = false;
  private bulkRowTotal: number | null = null;
  private bulkRowCounts: number[] = [];
  private sqlFound: boolean | null = null;

  constructor(host: PlsqlHost) {
    this.host = host;
  }

  run(block: Block): void {
    this.drive(this.runSteps(block));
  }

  *runSteps(block: Block): Generator<void, void, void> {
    const root = new Scope(null);
    yield* this.execBlockSteps(block, root);
  }

  *runStepsWithBinds(block: Block, binds: Map<string, { type: string; value: Scalar }>): Generator<void, void, void> {
    const root = new Scope(null);
    for (const [name, bind] of binds) root.declareVar(name, { type: { name: bind.type.replace(/\(.*$/, '').trim().toUpperCase() || 'VARCHAR2', args: [] }, value: bind.value, constant: false });
    for (const slot of root.vars.values()) this.hostBindSlots.add(slot);
    try {
      yield* this.execBlockSteps(block, root);
    } finally {
      for (const [name, bind] of binds) bind.value = (root.vars.get(name.toUpperCase())?.value ?? null) as Scalar;
    }
  }

  openUnit(declarations: readonly Declaration[]): Scope {
    const shared = new Scope(null);
    for (const declaration of declarations) this.declare(declaration, shared);
    return shared;
  }

  runWithin(shared: Scope, block: Block, preset: ReadonlyMap<string, Scalar>, assignmentRefusals: ReadonlyMap<string, string>): Map<string, Scalar> {
    for (const [name, value] of preset) shared.declareVar(name, { type: { name: 'VARCHAR2', args: [] }, value, constant: false, assignmentRefusal: assignmentRefusals.get(name) });
    this.drive(this.execBlockSteps(block, shared));
    return new Map([...preset.keys()].map(name => [name, (shared.vars.get(name.toUpperCase())?.value ?? null) as Scalar]));
  }

  runWithVariables(block: Block, preset: ReadonlyMap<string, Scalar>, assignmentRefusals: ReadonlyMap<string, string> = new Map()): Map<string, Scalar> {
    const root = new Scope(null);
    for (const [name, value] of preset) root.declareVar(name, { type: { name: 'VARCHAR2', args: [] }, value, constant: false, assignmentRefusal: assignmentRefusals.get(name) });
    this.drive(this.execBlockSteps(block, root));
    const after = new Map<string, Scalar>();
    for (const name of preset.keys()) after.set(name, (root.vars.get(name.toUpperCase())?.value ?? null) as Scalar);
    return after;
  }

  private uninterruptible = 0;

  private drive(steps: Generator<void, void, void>): void {
    this.uninterruptible += 1;
    try {
      let step = steps.next();
      while (!step.done) step = steps.next();
    } finally {
      this.uninterruptible -= 1;
    }
  }

  private execBlock(block: Block, parent: Scope): void {
    this.drive(this.execBlockSteps(block, parent));
  }

  private execStmts(stmts: Stmt[], scope: Scope): void {
    this.drive(this.execStmtsSteps(stmts, scope));
  }

  private *pauseWhenSliceSpent(): Generator<void, void, void> {
    if (this.host.sliceSpent?.() === true) yield;
  }

  private *execBlockSteps(block: Block, parent: Scope): Generator<void, void, void> {
    const scope = parent.child();
    for (const d of block.declarations) this.declare(d, scope);
    const autonomous = block.declarations.some(
      d => d.kind === 'pragma' && d.name.toUpperCase() === 'AUTONOMOUS_TRANSACTION');
    if (autonomous) this.host.beginAutonomousScope?.();
    try {
      yield* this.execStmtsSteps(block.body, scope);
    } catch (e) {
      if (e instanceof ExitSignal || e instanceof ContinueSignal || e instanceof ReturnSignal || e instanceof GotoSignal) throw e;
      const ex = this.toPlsqlException(e);
      const handler = this.matchHandler(block, ex, scope);
      if (!handler) throw ex;
      const prevCode = this.sqlcode;
      const prevErr = this.sqlerrm;
      const unboundUser = ex.errorCode === 6510 || (ex.message === UNHANDLED_USER_EXCEPTION && ex.exceptionName !== 'USER_DEFINED');
      this.sqlcode = unboundUser ? USER_DEFINED_SQLCODE : this.computeSqlcode(ex);
      const keepsFrames = ex.fromSql && NESTED_UNIT_FRAME.test(ex.message);
      const trace = [...(keepsFrames ? ex.message.split('\n').filter(isBacktraceLine) : []), ...ex.unwound(line => this.backtraceAt(line))];
      this.sqlerrm = unboundUser ? USER_DEFINED_SQLERRM : [...firstCompilationError(ex.message).split('\n'), ...(ex.fromSql ? ex.cause : [])].filter(entry => keepsFrames || !isBacktraceLine(entry)).concat(ex.sqlFrames).join('\n');
      const prevHandled = this.handled;
      this.handled = { failure: ex, trace };
      try {
        yield* this.execStmtsSteps(handler.body, scope);
      } catch (raised) {
        if (raised instanceof PlsqlException && raised !== ex && raised.rethrows !== ex && !raised.replacesStack && raised.errorCode !== COMPILATION_FAILURE) raised.cause.push(ex.message, ...trace);
        throw raised;
      } finally {
        this.sqlcode = prevCode;
        this.sqlerrm = prevErr;
        this.handled = prevHandled;
      }
    } finally {
      if (autonomous) this.host.endAutonomousScope?.();
    }
  }

  private missingElement(collection: PlsqlCollection, key: unknown): PlsqlException {
    const deletedInside = typeof key === 'number' && key >= 1 && [...collection.entries.keys()].some(k => typeof k === 'number' && k > key);
    if (collection.form !== 'assoc' && typeof key === 'number' && key < 1) return new PlsqlException('SUBSCRIPT_OUTSIDE_LIMIT', 6532, 'ORA-06532: Subscript outside of limit');
    return collection.form === 'assoc' || deletedInside
      ? new PlsqlException('NO_DATA_FOUND', 1403, 'ORA-01403: no data found')
      : new PlsqlException('SUBSCRIPT_BEYOND_COUNT', 6533, 'ORA-06533: Subscript beyond count');
  }

  private matchHandler(block: Block, ex: PlsqlException, scope: Scope) {
    for (const h of block.handlers) {
      if (h.others) return h;
      for (const nm of h.names) {
        if (nm === ex.exceptionName) return h;
        const userEx = scope.findException(nm);
        if (userEx && (userEx.code === ex.errorCode || (userEx.named === true && Math.abs(userEx.code) === Math.abs(ex.errorCode)))) return h;
        const pre = findPredefinedException(nm);
        if (pre && (pre.errorCode === ex.errorCode || pre.name === ex.exceptionName)) return h;
      }
    }
    return null;
  }

  private computeSqlcode(ex: PlsqlException): number {
    if (ex.exceptionName === 'NO_DATA_FOUND') return 100;
    if (ex.errorCode < 0) return ex.errorCode;
    return -ex.errorCode;
  }

  private toPlsqlException(e: unknown): PlsqlException {
    if (e instanceof PlsqlException) return e;
    const failure = this.engineFailure(e instanceof Error ? e.message : String(e));
    failure.fromSql = true;
    return failure;
  }

  private engineFailure(msg: string): PlsqlException {
    const pre = matchPredefinedException(msg);
    if (pre) return new PlsqlException(pre.name, pre.errorCode, msg.includes('ORA-') ? msg : pre.defaultMessage);
    const m = msg.match(/ORA-?(\d{1,5})/);
    const code = m ? parseInt(m[1], 10) : 6510;
    return new PlsqlException('USER_DEFINED', code, msg, false);
  }

  private declare(d: Declaration, scope: Scope): void {
    switch (d.kind) {
      case 'var': {
        const declared = this.withoutSubtype(this.unanchored(d.type, scope) ?? d.type, scope);
        const type = d.notNull ? { ...declared, notNull: true } : declared;
        const value = d.init ? this.coerceToType(this.evalExpr(d.init, scope), type, scope) : this.defaultForType(type, scope);
        scope.declareVar(d.name, { type, value, constant: d.constant });
        break;
      }
      case 'exception':
        scope.exceptions.set(d.name, { code: -(20000 + scope.exceptions.size + 1), named: false });
        break;
      case 'pragma_exception_init': {
        const ex = scope.exceptions.get(d.exceptionName) ?? { code: d.code };
        ex.code = d.code;
        ex.named = true;
        scope.exceptions.set(d.exceptionName, ex);
        break;
      }
      case 'cursor':
        scope.cursorDecls.set(d.name, d);
        break;
      case 'type':
        if (d.def.form === 'record') {
          scope.recordTypes.set(d.name, { fields: d.def.fields });
        } else if (d.def.form === 'subtype') {
          scope.subtypes.set(d.name, d.def.base);
        } else if (d.def.form === 'table') {
          scope.collectionTypes.set(d.name, { form: 'table', element: d.def.element, indexed: d.def.indexed, stringKeys: d.def.stringKeys, limit: null });
        } else {
          scope.collectionTypes.set(d.name, { form: 'varray', element: d.def.element, indexed: false, limit: d.def.limit });
        }
        break;
      case 'subprogram':
        scope.subprograms.set(d.name, d);
        break;
      case 'pragma':
        // Compile-time directive (AUTONOMOUS_TRANSACTION, …): the simulator
        // runs every statement in the session's single transaction context,
        // so these have no runtime effect.
        break;
    }
  }

  private readonly pipedRows: PlsqlValue[] = [];

  pipedCollection(typeName: string): PlsqlCollection {
    const piped = new PlsqlCollection(typeName, 'table');
    this.pipedRows.forEach((value, index) => piped.entries.set(index + 1, value));
    return piped;
  }

  private findCollectionType(scope: Scope, name: string): CollectionTypeDef | undefined {
    return scope.findCollectionType(name) ?? this.host.collectionType?.(name);
  }

  private collectionElement(collection: PlsqlCollection, value: PlsqlValue, scope: Scope): PlsqlValue {
    const element = this.findCollectionType(scope, collection.typeName.toUpperCase())?.element;
    return element === undefined ? value : this.coerceToType(value, this.unanchored(element, scope) ?? element, scope);
  }

  private objectFrom(typeName: string, values: readonly PlsqlValue[], scope: Scope): PlsqlRecord | undefined {
    const definition = this.host.objectType?.(typeName);
    if (definition === undefined) return undefined;
    if (values.length !== definition.fields.length) throw new PlsqlException('USER_DEFINED', 6550, `PLS-00306: wrong number or types of arguments in call to '${typeName}'`);
    const record = new PlsqlRecord(typeName);
    definition.fields.forEach(({ name, type }, index) => record.fields.set(name, { type, value: this.coerceToType(values[index], type, scope), constant: false }));
    return record;
  }

  private fromTypeInstance(instance: TypeInstance, scope: Scope): PlsqlValue {
    const typeName = `${instance.owner}.${instance.typeName}`;
    const values = instance.values.map(value => {
      const nested = asTypeInstance(value);
      return nested === null ? value as PlsqlValue : this.fromTypeInstance(nested, scope);
    });
    if (instance.kind === 'OBJECT') {
      const fields = this.host.objectType?.(typeName)?.fields ?? [];
      return this.objectFrom(typeName, values.map((value, index) => this.cellAs(value, fields[index]?.type.name)), scope) ?? null;
    }
    const collection = new PlsqlCollection(typeName, instance.kind === 'VARRAY' ? 'varray' : 'table', this.findCollectionType(scope, typeName)?.limit ?? null);
    values.forEach((value, index) => collection.entries.set(index + 1, value));
    return collection;
  }

  private withoutSubtype(type: TypeRef, scope: Scope): TypeRef {
    let resolved = type;
    for (const seen = new Set<string>(); !seen.has(resolved.name);) {
      const base = scope.findSubtype(resolved.name) ?? (resolved.name.includes('.') ? this.host.packageSubtype?.(resolved.name) : undefined);
      if (base === undefined) return resolved;
      seen.add(resolved.name);
      const range = resolved.range ?? base.range;
      resolved = {
        ...base,
        args: resolved.args.length > 0 ? resolved.args : base.args,
        ...(range !== undefined ? { range } : {}),
        ...(resolved.notNull === true || base.notNull === true ? { notNull: true } : {}),
      };
    }
    return resolved;
  }

  private defaultForType(declared: TypeRef, scope: Scope): PlsqlValue {
    const type = this.withoutSubtype(declared, scope);
    const rt = scope.findRecordType(type.name);
    if (rt) {
      const rec = new PlsqlRecord(type.name);
      for (const f of rt.fields) {
        rec.fields.set(f.name, { type: f.type, value: f.init ? this.evalExpr(f.init, scope) : this.defaultForType(f.type, scope), constant: false });
      }
      return rec;
    }
    const ct = this.findCollectionType(scope, type.name);
    if (ct) {
      const declared = new PlsqlCollection(type.name, ct.form === 'varray' ? 'varray' : (ct.indexed ? 'assoc' : 'table'), ct.limit, ct.stringKeys === true);
      declared.initialized = declared.form === 'assoc';
      return declared;
    }
    if (type.anchored?.kind === 'ROWTYPE') return new PlsqlRecord(type.name);
    return null;
  }

  private coerceToType(value: PlsqlValue, declared: TypeRef, scope: Scope): PlsqlValue {
    const type = this.withoutSubtype(declared, scope);
    if (value === null && type.notNull === true) throw new PlsqlException('VALUE_ERROR', 6502, 'ORA-06502: PL/SQL: numeric or value error');
    const instance = asTypeInstance(value);
    const converted = instance === null ? this.convertedToType(value, type) : this.fromTypeInstance(instance, scope);
    if (type.range !== undefined && typeof converted === 'number' && (converted < type.range.low || converted > type.range.high)) {
      throw new PlsqlException('VALUE_ERROR', 6502, 'ORA-06502: PL/SQL: numeric or value error');
    }
    return converted;
  }

  private formalType(declared: TypeRef, scope: Scope): TypeRef {
    const type = this.withoutSubtype(declared, scope);
    if (type === declared) return declared;
    return { ...type, args: [] };
  }

  private convertedToType(value: PlsqlValue, type: TypeRef): PlsqlValue {
    if (value === null) return null;
    if (value instanceof PlsqlRecord || value instanceof PlsqlCollection) return value;
    const base = type.name.toUpperCase();
    const floating = binaryFloatingTypeNamed(base);
    if (floating !== null) {
      const converted = typeof value === 'number' ? toBinaryFloating(value, floating) : parseBinaryFloating(String(value), floating);
      if (converted === undefined) throw new PlsqlException('VALUE_ERROR', 6502, 'ORA-06502: PL/SQL: numeric or value error: character to number conversion error');
      return converted;
    }
    const subtypeFloor = PLS_INTEGER_SUBTYPE_FLOOR[base];
    if (subtypeFloor !== undefined) {
      const n = typeof value === 'number' ? value : Number(value);
      if (typeof value === 'string' && isNaN(n)) throw new PlsqlException('VALUE_ERROR', 6502, 'ORA-06502: PL/SQL: numeric or value error: character to number conversion error');
      if (n < subtypeFloor) throw new PlsqlException('VALUE_ERROR', 6502, 'ORA-06502: PL/SQL: numeric or value error');
      return n;
    }
    if (base.startsWith('NUMBER') || base === 'INTEGER' || base === 'INT' || base === 'PLS_INTEGER'
      || base === 'BINARY_INTEGER' || base === 'SIMPLE_INTEGER' || base === 'FLOAT' || base === 'DEC' || base === 'DECIMAL' || base === 'NUMERIC' || base === 'SMALLINT') {
      const n = typeof value === 'number' ? value : Number(value);
      if (typeof value === 'string' && isNaN(n)) throw new PlsqlException('VALUE_ERROR', 6502, 'ORA-06502: PL/SQL: numeric or value error: character to number conversion error');
      if (isNaN(n)) return null;
      if (/^(?:PLS_INTEGER|BINARY_INTEGER|SIMPLE_INTEGER)$/.test(base) && Math.abs(n) > PLS_INTEGER_LIMIT) throw new PlsqlException('NUMERIC_OVERFLOW', 1426, 'ORA-01426: numeric overflow');
      const precision = base === 'NUMBER' ? type.args[0] : undefined;
      const rounded = precision !== undefined || (base === 'NUMBER' && type.args[1] !== undefined) ? roundNumber(n, type.args[1] ?? 0) : n;
      if (precision !== undefined && Math.abs(rounded) >= 10 ** (precision - (type.args[1] ?? 0))) throw new PlsqlException('VALUE_ERROR', 6502, 'ORA-06502: PL/SQL: numeric or value error: number precision too large');
      return rounded;
    }
    if (base === 'BOOLEAN') return typeof value === 'boolean' ? value : null;
    if (base.startsWith('VARCHAR') || base.startsWith('CHAR') || base.startsWith('NVARCHAR')
      || base.startsWith('NCHAR') || base === 'STRING' || base === 'CLOB' || base === 'LONG') {
      const text = value instanceof Date || typeof value === 'number' ? this.toText(value) : String(value);
      const limit = SIZED_TEXT.test(base) ? type.args[0] : undefined;
      if (limit !== undefined && text.length > limit) throw new PlsqlException('VALUE_ERROR', 6502, 'ORA-06502: PL/SQL: numeric or value error: character string buffer too small');
      return text;
    }
    const kind = dateTimeKindOf(base);
    if (kind !== null) {
      const moment = this.toDateTime(value, kind);
      return moment instanceof DateTimeValue ? moment.withPrecision(type.args[0]) : moment;
    }
    if (typeof value === 'string' && base.startsWith('INTERVAL ')) return intervalOfType(value, base) ?? value;
    return value;
  }

  private *execStmtsSteps(stmts: Stmt[], scope: Scope): Generator<void, void, void> {
    let i = 0;
    while (i < stmts.length) {
      try {
        yield* this.execStmtSteps(stmts[i], scope);
      } catch (caught) {
        const sig = caught instanceof Error ? this.toPlsqlException(caught) : caught;
        if (sig instanceof PlsqlException && sig.line === undefined) sig.line = (stmts[i] as { line?: number }).line;
        if (sig instanceof GotoSignal) {
          const idx = stmts.findIndex(s => s.kind === 'labelMark' && s.label === sig.label);
          if (idx >= 0) { i = idx + 1; continue; }
        }
        throw sig;
      }
      i++;
    }
  }

  private *sleepSteps(seconds: number): Generator<void, void, void> {
    const awake = this.uninterruptible > 0 ? undefined : this.host.sleepFor?.(seconds);
    while (awake !== undefined && !awake()) yield;
  }

  private *execStmtSteps(s: Stmt, scope: Scope): Generator<void, void, void> {
    switch (s.kind) {
      case 'null': case 'labelMark': return;
      case 'block': yield* this.execBlockSteps(s, scope); return;
      case 'assign':
        this.execAssign(s.target, this.evalExpr(s.value, scope), scope);
        return;
      case 'if': {
        for (const b of s.branches) {
          if (this.truth(this.evalExpr(b.cond, scope))) { yield* this.execStmtsSteps(b.body, scope); return; }
        }
        if (s.elseBody) yield* this.execStmtsSteps(s.elseBody, scope);
        return;
      }
      case 'case': {
        if (s.selector) {
          const sel = this.evalExpr(s.selector, scope);
          for (const w of s.whens) {
            if (this.eq(sel, this.evalExpr(w.match, scope))) { yield* this.execStmtsSteps(w.body, scope); return; }
          }
        } else {
          for (const w of s.whens) {
            if (this.truth(this.evalExpr(w.match, scope))) { yield* this.execStmtsSteps(w.body, scope); return; }
          }
        }
        if (s.elseBody) { yield* this.execStmtsSteps(s.elseBody, scope); return; }
        throw new PlsqlException('CASE_NOT_FOUND', 6592, 'ORA-06592: CASE not found while executing CASE statement');
      }
      case 'loop': yield* this.runLoopSteps(s.label, () => true, s.body, scope, null); return;
      case 'while': yield* this.runLoopSteps(s.label, () => this.truth(this.evalExpr(s.cond, scope)), s.body, scope, null); return;
      case 'forNum': yield* this.runForNumSteps(s, scope); return;
      case 'forCursor': yield* this.runForCursorSteps(s, scope); return;
      case 'exit': {
        if (s.when && !this.truth(this.evalExpr(s.when, scope))) return;
        throw new ExitSignal(s.label);
      }
      case 'continue': {
        if (s.when && !this.truth(this.evalExpr(s.when, scope))) return;
        throw new ContinueSignal(s.label);
      }
      case 'goto': throw new GotoSignal(s.label);
      case 'return': throw new ReturnSignal(s.value ? this.evalExpr(s.value, scope) : null);
      case 'raise': this.execRaise(s.name, scope); return;
      case 'open': this.execOpen(s.cursorName, s.args, scope); return;
      case 'openFor': this.execOpenFor(s.varName, s.query, scope, s.dynamic, s.using); return;
      case 'fetch': this.execFetch(s, scope); return;
      case 'close': this.execClose(s.cursorName, scope); return;
      case 'selectInto': this.execSelectInto(s, scope); return;
      case 'sql': this.execDml(s.sql, scope, true); return;
      case 'executeImmediate': this.execExecuteImmediate(s, scope); return;
      case 'call':
        try {
          const seconds = requestedSleep(s.name.toUpperCase(), s.args, this.packageCallSite(scope));
          if (seconds === null) this.execCall(s.name, s.args, s.rawArgs, scope);
          else yield* this.sleepSteps(seconds);
        } catch (failure) {
          if (failure instanceof PlsqlException && failure.errorCode === 6550 && failure.offset === undefined) failure.offset = s.offset;
          throw failure;
        }
        return;
      case 'pipeRow': this.pipedRows.push(this.evalExpr(s.value, scope)); return;
    }
  }

  private *runLoopSteps(label: string | null, cond: () => boolean, body: Stmt[], scope: Scope, beforeIter: (() => void) | null): Generator<void, void, void> {
    let guard = MAX_LOOP;
    while (cond()) {
      if (guard-- <= 0) throw new PlsqlException('STORAGE_ERROR', 6500, 'ORA-06500: PL/SQL: storage error (loop limit exceeded)');
      const iterScope = scope.child();
      if (beforeIter) beforeIter();
      yield* this.pauseWhenSliceSpent();
      try {
        yield* this.execStmtsSteps(body, iterScope);
      } catch (sig) {
        if (sig instanceof ExitSignal) {
          if (sig.label === null || sig.label === label) return;
          throw sig;
        }
        if (sig instanceof ContinueSignal) {
          if (sig.label === null || sig.label === label) continue;
          throw sig;
        }
        throw sig;
      }
    }
  }

  private *runForNumSteps(s: Extract<Stmt, { kind: 'forNum' }>, scope: Scope): Generator<void, void, void> {
    const lo = Number(this.evalExpr(s.low, scope));
    const hi = Number(this.evalExpr(s.high, scope));
    const values: number[] = [];
    if (s.reverse) { for (let v = hi; v >= lo; v--) values.push(v); }
    else { for (let v = lo; v <= hi; v++) values.push(v); }
    let idx = 0;
    if (s.bulk) { this.bulkRowTotal = 0; this.sqlRowCount = 0; this.bulkRowCounts = []; }
    try {
      yield* this.runLoopIndexedSteps(s.label, () => idx < values.length, s.body, scope, () => {
        const sc = scope.child();
        sc.declareVar(s.varName, { type: { name: 'PLS_INTEGER', args: [] }, value: values[idx], constant: true });
        idx++;
        return sc;
      });
    } finally {
      if (s.bulk) this.bulkRowTotal = null;
    }
  }

  private *runLoopIndexedSteps(label: string | null, cond: () => boolean, body: Stmt[], parent: Scope, makeScope: () => Scope): Generator<void, void, void> {
    let guard = MAX_LOOP;
    while (cond()) {
      if (guard-- <= 0) throw new PlsqlException('STORAGE_ERROR', 6500, 'ORA-06500: PL/SQL: storage error');
      const iterScope = makeScope();
      yield* this.pauseWhenSliceSpent();
      try {
        yield* this.execStmtsSteps(body, iterScope);
      } catch (sig) {
        if (sig instanceof ExitSignal) { if (sig.label === null || sig.label === label) return; throw sig; }
        if (sig instanceof ContinueSignal) { if (sig.label === null || sig.label === label) continue; throw sig; }
        throw sig;
      }
    }
  }

  private *runForCursorSteps(s: Extract<Stmt, { kind: 'forCursor' }>, scope: Scope): Generator<void, void, void> {
    let bound: BoundStaticSql;
    let decl: CursorDecl | null = null;
    if (s.query) {
      bound = this.bindStaticSql(s.query, scope);
    } else {
      decl = scope.findCursorDecl(s.cursorName!) ?? null;
      if (!decl) throw new PlsqlException('USER_DEFINED', 6550, `ORA-06550: cursor ${s.cursorName} not declared`);
      this.refuseOpenCursor(s.cursorName!, decl, scope);
      const childScope = scope.child();
      this.bindCursorParams(decl, s.args, childScope, scope, 'for');
      bound = this.bindStaticSql(decl.query, childScope);
    }
    const cursor: CursorRuntime = { decl, query: bound.sql, rows: null, columns: [], position: -1, isOpen: true, rowCount: 0, drivesLoop: true };
    if (decl !== null) this.setCursor(s.cursorName!, scope, cursor);
    let failedAtEnd: PlsqlException | null = null;
    try {
      yield* this.runCursorRowsSteps(s, scope, bound, cursor);
      if (!cursor.isOpen) failedAtEnd = invalidCursor();
    } catch (caught) {
      if (caught instanceof ExitSignal || caught instanceof ContinueSignal || caught instanceof ReturnSignal || caught instanceof GotoSignal) throw caught;
      const failure = this.toPlsqlException(caught);
      failure.line ??= (s as { line?: number }).line;
      failure.leaveCursorLoop(line => this.backtraceAt(line));
      if (cursor.isOpen) throw failure;
      const closing = invalidCursor();
      closing.cause.push(failure.message, ...failure.unwound(line => this.backtraceAt(line)));
      throw closing;
    } finally {
      closeCursor(cursor);
    }
    if (failedAtEnd === null) return;
    failedAtEnd.line = s.endLine;
    throw failedAtEnd;
  }

  private *runCursorRowsSteps(s: Extract<Stmt, { kind: 'forCursor' }>, scope: Scope, bound: BoundStaticSql, cursor: CursorRuntime): Generator<void, void, void> {
    const rs = this.runQuery(bound.sql, bound.cursor);
    cursor.rows = rs.rows;
    let idx = 0;
    const anotherRow = (): boolean => {
      if (!cursor.isOpen) throw invalidCursor();
      return idx < rs.rows.length;
    };
    yield* this.runLoopIndexedSteps(s.label, anotherRow, s.body, scope, () => {
      cursor.position = idx;
      cursor.rowCount = idx + 1;
      const sc = scope.child();
      const rec = new PlsqlRecord(s.varName);
      rs.columns.forEach((c, ci) => {
        rec.fields.set(c.toUpperCase(), { type: { name: 'ANY', args: [] }, value: rs.rows[idx][ci] ?? null, constant: false });
      });
      sc.declareVar(s.varName, { type: { name: 'ROWTYPE', args: [] }, value: rec, constant: false });
      idx++;
      return sc;
    });
  }

  private bindCursorParams(decl: CursorDecl, args: CallArg[], target: Scope, evalScope: Scope, site: 'open' | 'for'): void {
    decl.params.forEach((p, i) => {
      const arg = args.find(a => a.name === p.name) ?? (args[i] && !args[i].name ? args[i] : undefined);
      if (arg === undefined && p.init === null) {
        const wrongArguments = new PlsqlException('USER_DEFINED', 6550, `PLS-00306: wrong number or types of arguments in call to '${decl.name}'`);
        wrongArguments.culprit = site === 'open' ? 'OPEN' : decl.name;
        if (site === 'open') wrongArguments.ignoredStatementKind = 'SQL ';
        throw wrongArguments;
      }
      const v = arg ? this.evalExpr(arg.value, evalScope) : this.evalExpr(p.init!, target);
      const type = this.formalType(p.type, target);
      target.declareVar(p.name, { type, value: this.coerceToType(v, type, target), constant: false });
    });
  }

  private execRaise(name: string | null, scope: Scope): void {
    if (name === null) {
      if (this.handled === null) throw new PlsqlException('USER_DEFINED', this.sqlcode || 6510, this.sqlerrm);
      const { failure, trace } = this.handled;
      const again = new PlsqlException(
        failure.exceptionName, failure.errorCode, this.sqlcode === USER_DEFINED_SQLCODE ? UNHANDLED_USER_EXCEPTION : failure.message, failure.userDefined);
      again.cause.push(...trace);
      again.rethrows = failure;
      throw again;
    }
    const up = name.toUpperCase();
    const userEx = scope.findException(up);
    if (userEx) {
      const unbound = userEx.named === false;
      throw new PlsqlException(up, userEx.code, unbound ? 'ORA-06510: PL/SQL: unhandled user-defined exception' : userEx.code > -20000 ? oracleMessageOfCode(userEx.code) ?? `ORA-${String(Math.abs(userEx.code)).padStart(5, '0')}: exception ${up}` : userEx.code <= -20000 ? `ORA-${String(Math.abs(userEx.code)).padStart(5, '0')}: ` : `ORA-${String(Math.abs(userEx.code)).padStart(5, '0')}: exception ${up}`, userEx.code <= -20000);
    }
    const pre = findPredefinedException(up);
    if (pre) throw new PlsqlException(pre.name, pre.errorCode, pre.defaultMessage);
    if (!up.includes('.')) {
      const undeclared = new PlsqlException('USER_DEFINED', 6550, `PLS-00201: identifier '${up}' must be declared`);
      undeclared.culprit = up;
      throw undeclared;
    }
    throw new PlsqlException(up, 6510, `ORA-06510: PL/SQL: unhandled user-defined exception (${up})`, true);
  }

  private execAssign(target: AssignTarget, value: PlsqlValue, scope: Scope): void {
    if (target.kind === 'ident') {
      const slot = scope.findSlot(target.name);
      if (!slot) throw new PlsqlException('USER_DEFINED', 6550, `PLS-00201: identifier '${target.name}' must be declared`);
      if (slot.assignmentRefusal !== undefined) throw new PlsqlException('USER_DEFINED', oracleErrorCode(slot.assignmentRefusal), slot.assignmentRefusal);
      if (isCursorRuntime(value)) { this.setCursor(target.name, scope, value); return; }
      if (slot.constant) {
        const refusal = new PlsqlException('USER_DEFINED', 6550, `PLS-00363: expression '${target.name}' cannot be used as an assignment target`);
        refusal.culprit = target.name;
        throw refusal;
      }
      slot.value = this.coerceToType(value, slot.type, scope);
      return;
    }
    if (target.kind === 'member') {
      // `pkg.var := …` from outside the package: assign the slot in the
      // package's session scope (public members only).
      const prefix = this.targetStaticName(target.object);
      if (prefix && !scope.findSlot(prefix.split('.')[0])) {
        const pkgMember = this.resolvePackageMember(`${prefix}.${target.name}`);
        if (pkgMember) {
          this.assignPackageMember(pkgMember.handle, pkgMember.member, value, scope, `${prefix}.${target.name}`);
          return;
        }
      }
      const obj = this.resolveTarget(target.object, scope) ?? this.recordFilledAt(target.object, scope);
      if (obj instanceof PlsqlRecord) {
        const f = obj.fields.get(target.name) ?? { type: { name: 'ANY', args: [] }, value: null, constant: false };
        f.value = f.type.name === 'ANY' ? value : this.coerceToType(value, f.type, scope);
        obj.fields.set(target.name, f);
        return;
      }
      if (obj === null && this.holdsObject(target.object, scope)) throw uninitializedComposite();
      throw new PlsqlException('USER_DEFINED', 6550, `PLS-00302: component '${target.name}' must be declared`);
    }
    const base = this.resolveTarget(target.base, scope);
    if (base instanceof PlsqlCollection) {
      const key = base.key(this.evalExpr(target.index, scope));
      if (!base.initialized) throw new PlsqlException('COLLECTION_IS_NULL', 6531, 'ORA-06531: Reference to uninitialized collection');
      if (base.form === 'varray' && typeof key === 'number' && base.limit !== null && key > base.limit) throw new PlsqlException('SUBSCRIPT_OUTSIDE_LIMIT', 6532, 'ORA-06532: Subscript outside of limit');
      if (base.form !== 'assoc' && typeof key === 'number' && !base.entries.has(key) && key > Number(base.last() ?? 0)) throw new PlsqlException('SUBSCRIPT_BEYOND_COUNT', 6533, 'ORA-06533: Subscript beyond count');
      base.entries.set(key, this.collectionElement(base, value, scope));
      return;
    }
    throw new PlsqlException('USER_DEFINED', 6550, 'PLS-00382: expression is of wrong type');
  }

  private holdsObject(target: AssignTarget, scope: Scope): boolean {
    if (target.kind !== 'ident') return true;
    const slot = scope.findSlot(target.name);
    return slot !== undefined && this.host.objectType?.(slot.type.name) !== undefined;
  }

  /** Static dotted name of an assignment-target chain, or null. */
  private targetStaticName(target: AssignTarget): string | null {
    if (target.kind === 'ident') return target.name.toUpperCase();
    if (target.kind === 'member') {
      const base = this.targetStaticName(target.object);
      return base ? `${base}.${target.name.toUpperCase()}` : null;
    }
    return null;
  }

  private assignPackageMember(handle: PackageRuntimeHandle, member: string, value: PlsqlValue, scope: Scope, typedName: string): void {
    this.requirePublicMember(handle, member);
    const pkgScope = this.packageInstanceScope(handle);
    const slot = pkgScope.findSlot(member);
    if (!slot) {
      throw new PlsqlException('USER_DEFINED', 6550, `PLS-00302: component '${member}' must be declared`);
    }
    if (slot.constant) {
      const refusal = new PlsqlException('USER_DEFINED', 6550, `PLS-00363: expression '${typedName.toUpperCase()}' cannot be used as an assignment target`);
      refusal.culprit = member;
      throw refusal;
    }
    slot.value = this.coerceToType(value, slot.type, scope);
  }

  private recordFilledAt(target: AssignTarget, scope: Scope): PlsqlValue {
    if (target.kind !== 'index') return null;
    const collection = this.resolveTarget(target.base, scope);
    if (!(collection instanceof PlsqlCollection) || collection.form !== 'assoc') return null;
    const element = this.findCollectionType(scope, collection.typeName.toUpperCase())?.element;
    const record = element === undefined ? null : this.defaultForType(element, scope);
    if (record instanceof PlsqlRecord) collection.entries.set(collection.key(this.evalExpr(target.index, scope)), record);
    return record;
  }

  private resolveTarget(target: AssignTarget, scope: Scope): PlsqlValue {
    if (target.kind === 'ident') {
      const slot = scope.findSlot(target.name);
      if (!slot) throw new PlsqlException('USER_DEFINED', 6550, `PLS-00201: identifier '${target.name}' must be declared`);
      return slot.value;
    }
    if (target.kind === 'member') {
      const obj = this.resolveTarget(target.object, scope);
      if (obj instanceof PlsqlRecord) return obj.fields.get(target.name)?.value ?? null;
      return null;
    }
    const base = this.resolveTarget(target.base, scope);
    if (base instanceof PlsqlCollection) return base.entries.get(base.key(this.evalExpr(target.index, scope))) ?? null;
    return null;
  }

  private refuseOpenCursor(name: string, decl: CursorDecl, scope: Scope): void {
    if (scope.findCursor(name)?.isOpen !== true) return;
    const failure = new PlsqlException('CURSOR_ALREADY_OPEN', 6511, ORACLE_ERRORS.ORA_06511);
    if (decl.queryLine !== undefined) failure.origin.push(this.backtraceAt(decl.queryLine));
    throw failure;
  }

  private execOpen(name: string, args: CallArg[], scope: Scope): void {
    const decl = scope.findCursorDecl(name);
    if (!decl) throw invalidCursor();
    this.refuseOpenCursor(name, decl, scope);
    const childScope = scope.child();
    this.bindCursorParams(decl, args, childScope, scope, 'open');
    const bound = this.bindStaticSql(decl.query, childScope);
    try {
      const rs = this.runQuery(bound.sql, bound.cursor);
      this.setCursor(name, scope, { decl, query: bound.sql, rows: rs.rows, columns: rs.columns, position: -1, isOpen: true, rowCount: 0 });
    } catch (failure) {
      if (!FETCH_TIME_ERRORS.has(this.toPlsqlException(failure).errorCode)) throw failure;
      this.setCursor(name, scope, { decl, query: bound.sql, rows: null, columns: [], position: -1, isOpen: true, rowCount: 0, failure });
    }
  }

  private execOpenFor(varName: string, query: string, scope: Scope, dynamic?: Expr, using: Expr[] = []): void {
    let sql: string;
    let cursor: StaticCursor | undefined;
    if (dynamic === undefined) ({ sql, cursor } = this.bindStaticSql(query, scope));
    else {
      const values = using.map(argument => this.evalExpr(argument, scope));
      const text = String(this.evalExpr(dynamic, scope) ?? '');
      sql = replacePlaceholders(text, (_, index) => this.toSqlLiteral(values[index] ?? null));
      cursor = { text, binds: values.map(value => this.auditedValue(value)) };
    }
    let rs: ReturnType<PlsqlInterpreter['runQuery']>;
    try {
      rs = this.runQuery(sql, cursor);
    } catch (failure) {
      this.setCursor(varName, scope, { decl: null, query: sql, rows: null, columns: [], position: -1, isOpen: true, rowCount: 0, failure });
      throw failure;
    }
    this.setCursor(varName, scope, { decl: null, query: sql, rows: rs.rows, columns: rs.columns, position: -1, isOpen: true, rowCount: 0, columnMeta: rs.columnMeta });
  }

  private setCursor(name: string, scope: Scope, rt: CursorRuntime): void {
    const up = name.toUpperCase();
    let s: Scope | null = scope;
    while (s) {
      if (s.cursors.has(up) || s.cursorDecls.has(up) || s.vars.has(up)) {
        s.cursors.set(up, rt);
        const slot = s.vars.get(up);
        if (slot !== undefined) slot.value = rt as unknown as PlsqlValue;
        return;
      }
      s = s.parent;
    }
    scope.cursors.set(up, rt);
  }

  private execFetch(s: Extract<Stmt, { kind: 'fetch' }>, scope: Scope): void {
    for (const target of s.intoTargets) {
      if (target !== null && target.kind === 'ident' && scope.findSlot(target.name) === undefined) {
        const undeclared = new PlsqlException('USER_DEFINED', 6550, `PLS-00201: identifier '${target.name.toUpperCase()}' must be declared`);
        undeclared.culprit = target.name;
        undeclared.ignoredStatementKind = 'SQL ';
        throw undeclared;
      }
    }
    const cur = scope.findCursor(s.cursorName);
    if (!cur || !cur.isOpen || cur.drivesLoop) throw invalidCursor();
    if (cur.failure !== undefined) throw cur.failure;
    const rows = cur.rows ?? [];
    if (s.bulk) {
      const limit = s.limit ? Number(this.evalExpr(s.limit, scope)) : Infinity;
      const collected: Scalar[][] = [];
      while (cur.position + 1 < rows.length && collected.length < limit) {
        cur.position++;
        collected.push(rows[cur.position]);
        cur.rowCount++;
      }
      this.fillBulkTargets(s.intoTargets, cur.columns ?? [], collected, scope);
      return;
    }
    if (cur.position + 1 >= rows.length) {
      cur.position = rows.length;
      return;
    }
    cur.position++;
    cur.rowCount++;
    const row = rows[cur.position];
    if (s.intoTargets.length === 1) {
      const t = s.intoTargets[0];
      const cur2 = this.resolveTarget(t, scope);
      if (cur2 instanceof PlsqlRecord || (cur2 === null && this.targetIsRecord(t, scope))) {
        const rec = new PlsqlRecord('ROW');
        cur.columns.forEach((c, ci) => rec.fields.set(c.toUpperCase(), { type: { name: 'ANY', args: [] }, value: row[ci] ?? null, constant: false }));
        this.execAssign(t, rec, scope);
        return;
      }
    }
    s.intoTargets.forEach((t, i) => this.execAssign(t, row[i] ?? null, scope));
  }

  private targetIsRecord(t: AssignTarget, scope: Scope): boolean {
    if (t.kind !== 'ident') return false;
    const slot = scope.findSlot(t.name);
    if (!slot) return false;
    return slot.type.anchored?.kind === 'ROWTYPE' || !!scope.findRecordType(slot.type.name);
  }

  private execClose(name: string, scope: Scope): void {
    const cur = scope.findCursor(name);
    if (!cur || !cur.isOpen) throw invalidCursor();
    closeCursor(cur);
  }

  private execSelectInto(s: Extract<Stmt, { kind: 'selectInto' }>, scope: Scope): void {
    const bound = this.bindStaticSql(s.sql, scope);
    const rs = this.runQuery(bound.sql, bound.cursor);
    if (s.bulk) {
      this.fillBulkTargets(s.intoTargets, rs.columns, rs.rows, scope);
      return;
    }
    if (rs.rows.length === 0) throw new PlsqlException('NO_DATA_FOUND', 1403, 'ORA-01403: no data found');
    if (rs.rows.length > 1) throw new PlsqlException('TOO_MANY_ROWS', 1422, 'ORA-01422: exact fetch returns more than requested number of rows');
    const row = rs.rows[0];
    if (s.intoTargets.length === 1 && this.targetIsRecord(s.intoTargets[0], scope)) {
      const rec = new PlsqlRecord('ROW');
      rs.columns.forEach((c, ci) => rec.fields.set(c.toUpperCase(), { type: { name: 'ANY', args: [] }, value: row[ci] ?? null, constant: false }));
      this.execAssign(s.intoTargets[0], rec, scope);
      return;
    }
    s.intoTargets.forEach((t, i) => this.execAssign(t, row[i] ?? null, scope));
  }

  private fillBulkTargets(targets: readonly AssignTarget[], columns: readonly string[], rows: Scalar[][], scope: Scope): void {
    targets.forEach((target, column) => {
      const coll = this.resolveTarget(target, scope);
      if (!(coll instanceof PlsqlCollection)) return;
      coll.entries.clear();
      coll.initialized = true;
      if (coll.form === 'varray' && coll.limit !== null && rows.length > coll.limit) {
        const refused = oracleError(ORACLE_ERRORS.ORA_22165, String(coll.limit + 1), '1', String(coll.limit));
        throw new PlsqlException('USER_DEFINED', oracleErrorCode(refused), refused);
      }
      const [names, projected] = targets.length > 1 ? [[columns[column]], rows.map(r => [r[column]])] : [columns, rows];
      projected.forEach((r, idx) => coll.entries.set(idx + 1, this.bulkElement(coll, names, r, scope)));
    });
  }

  private emptyElement(collection: PlsqlCollection, scope: Scope): PlsqlValue {
    const element = this.findCollectionType(scope, collection.typeName.toUpperCase())?.element;
    return element !== undefined && scope.findRecordType(element.name) !== undefined ? this.defaultForType(element, scope) : null;
  }

  private bulkElement(coll: PlsqlCollection, columns: readonly string[], row: Scalar[], scope: Scope): PlsqlValue {
    const element = this.findCollectionType(scope, coll.typeName.toUpperCase())?.element;
    const recordElement = columns.length > 1 || (element !== undefined && (element.anchored?.kind === 'ROWTYPE' || !!scope.findRecordType(element.name)));
    if (!recordElement) return this.bulkBoundElement(coll, row[0] ?? null, scope);
    const record = new PlsqlRecord('ROW');
    columns.forEach((name, position) => record.fields.set(name.toUpperCase(), { type: { name: 'ANY', args: [] }, value: row[position] ?? null, constant: false }));
    return record;
  }

  private bulkBoundElement(collection: PlsqlCollection, value: PlsqlValue, scope: Scope): PlsqlValue {
    try {
      return this.collectionElement(collection, value, scope);
    } catch (failure) {
      const refused = failure instanceof PlsqlException ? BULK_BIND_REFUSALS.find(({ suffix }) => failure.message.endsWith(suffix)) : undefined;
      throw refused === undefined ? failure : new PlsqlException('VALUE_ERROR', oracleErrorCode(refused.message), refused.message);
    }
  }

  private execExecuteImmediate(s: Extract<Stmt, { kind: 'executeImmediate' }>, scope: Scope): void {
    let sql = String(this.evalExpr(s.sqlExpr, scope) ?? '');
    let written: StaticCursor = { text: sql, binds: [] };
    if (/^\s*(?:BEGIN|DECLARE)\b/i.test(sql)) {
      if (s.using.length > 0) { this.execDynamicBlock(sql, s.using, scope); return; }
      const unterminated = unterminatedBlock(sql);
      if (unterminated !== null) throw new Error(blockCompilationMessage(unterminated)!);
    }
    const refusal = terminatorRefusal(sql);
    if (refusal !== null) throw new PlsqlException('USER_DEFINED', oracleErrorCode(refusal), refusal);
    const placeholders = placeholdersOf(s.returnInto === undefined ? sql : sql.replace(/\bRETURN(?:ING)?\b[\s\S]*$/i, '')).length;
    if (s.using.length > placeholders) throw new PlsqlException('USER_DEFINED', 1006, 'ORA-01006: bind variable does not exist');
    if (s.using.length < placeholders && (s.using.length > 0 || READS_OR_CHANGES_ROWS.test(sql))) throw new PlsqlException('USER_DEFINED', 1008, 'ORA-01008: not all variables bound');
    if (s.using.length > 0) {
      const values = s.using.map(argument => this.evalExpr(argument.expr, scope));
      written = { text: sql, binds: values.map(value => this.auditedValue(value)) };
      sql = replacePlaceholders(sql, (_, index) => this.toSqlLiteral(values[index] ?? null));
    }
    if (s.intoTargets.length > 0) {
      const rs = this.runQuery(sql, written);
      if (s.bulkInto) {
        this.fillBulkTargets(s.intoTargets, rs.columns, rs.rows, scope);
        return;
      }
      if (rs.rows.length === 0) throw new PlsqlException('NO_DATA_FOUND', 1403, 'ORA-01403: no data found');
      if (rs.rows.length > 1) throw new PlsqlException('TOO_MANY_ROWS', 1422, 'ORA-01422: exact fetch returns more than requested number of rows');
      s.intoTargets.forEach((t, i) => this.execAssign(t, rs.rows[0][i] ?? null, scope));
      return;
    }
    if (/^\s*(?:SELECT|WITH)\b/i.test(sql)) this.parseUnfetchedQuery(sql, scope, written);
    else this.execDml(sql, scope, false, s.returnInto, written);
  }

  private parseUnfetchedQuery(sql: string, scope: Scope, written: StaticCursor): void {
    if (this.host.openUnfetched === undefined) this.execDml(sql, scope, false, undefined, written);
    else this.host.openUnfetched(sql, written);
    this.sqlStatementExecuted = true;
    this.sqlRowCount = 0;
    this.sqlFound = false;
  }

  private execDynamicBlock(source: string, using: { mode: string; expr: Expr }[], scope: Scope): void {
    const { source: text, variables } = blockWithVariables(source);
    const names = [...variables.values()];
    const inner = new Scope(null);
    names.forEach((name, i) => {
      const supplied = using[i];
      inner.declareVar(name, { type: { name: 'ANY', args: [] }, value: supplied === undefined ? null : this.evalExpr(supplied.expr, scope), constant: false });
    });
    this.execBlock(this.compiledDynamicBlock(text, names), inner);
    names.forEach((name, i) => {
      const supplied = using[i];
      if (supplied === undefined || supplied.mode === 'IN') return;
      const target = this.exprToTarget(supplied.expr);
      if (target !== null) this.execAssign(target, inner.findSlot(name)?.value ?? null, scope);
    });
  }

  private compiledDynamicBlock(text: string, variables: readonly string[]): Block {
    const compiled = compileDynamicBlock(text, this.host, new Set(variables));
    if ('block' in compiled) return compiled.block;
    throw compiled.failure.error ?? new Error(blockCompilationMessage(compiled.failure) ?? ORACLE_ERRORS.ORA_00900);
  }

  private expandRecordDml(sql: string, scope: Scope): string {
    const insert = /^(\s*INSERT\s+INTO\s+((?:[A-Za-z][\w$#\uE000-\uEFFF]*\.)?[A-Za-z][\w$#\uE000-\uEFFF]*)\s+VALUES\s+)([A-Za-z][\w$#\uE000-\uEFFF]*(?:\s*\([^()]*\))?)(\s*(?:RETURN(?:ING)?\b[\s\S]*)?;?\s*)$/i.exec(sql);
    const update = /^(\s*UPDATE\s+((?:[A-Za-z][\w$#\uE000-\uEFFF]*\.)?[A-Za-z][\w$#\uE000-\uEFFF]*)(?:\s+[A-Za-z][\w$#\uE000-\uEFFF]*)?\s+SET\s+)ROW\s*=\s*([A-Za-z][\w$#\uE000-\uEFFF]*(?:\s*\([^()]*\))?)(\s[\s\S]*|;?\s*)$/i.exec(sql);
    const match = insert ?? update;
    if (match === null) return sql;
    const record = this.recordNamed(match[3], scope);
    if (!(record instanceof PlsqlRecord)) return sql;
    const columns = [...(this.host.statementColumns?.(`update ${match[2]}`) ?? [])];
    if (columns.length === 0) return sql;
    const literal = (column: string): string => this.toSqlLiteral(record.fields.get(column)?.value ?? null);
    if (insert !== null) return `${match[1]}(${columns.map(literal).join(', ')})${match[4]}`;
    return `${match[1]}${columns.map(column => `${column} = ${literal(column)}`).join(', ')}${match[4]}`;
  }

  private recordNamed(written: string, scope: Scope): PlsqlValue {
    const value = scope.findSlot(written.split('(')[0].trim())?.value ?? null;
    return written.includes('(') && value instanceof PlsqlCollection ? this.evalExpr(PlsqlParser.parseExpression(written), scope) : value;
  }

  private execDml(rawSql: string, scope: Scope, interpolate: boolean, explicit?: AssignTarget[], written?: StaticCursor): void {
    const sql = this.expandRecordDml(rawSql, scope);
    const tail = this.host.runSqlReturning === undefined || !/^\s*(?:INSERT|UPDATE|DELETE)\b/i.test(sql) ? null : /^([\s\S]*?)\b(RETURN(?:ING)?)\b([\s\S]+?)\bINTO\b([\s\S]*)$/i.exec(sql);
    if (tail === null) {
      if (!interpolate) { this.execSql(sql, written); return; }
      const bound = this.bindStaticSql(sql, scope);
      this.execSql(bound.sql, bound.cursor);
      return;
    }
    const bulk = /\bBULK\s+COLLECT\s*$/i.test(tail[3]);
    const returned = tail[3].replace(/\bBULK\s+COLLECT\s*$/i, '');
    const expressions = splitTopLevel(returned);
    const targets = explicit ?? splitTopLevel(tail[4].replace(/;\s*$/, '')).map(text => this.exprToTarget(PlsqlParser.parseExpression(text)));
    if (targets.some(t => t === null)) throw new PlsqlException('USER_DEFINED', 6550, 'PLS-00382: expression is of wrong type');
    const placeholders = expressions.map((_, i) => `:${RETURNING_PLACEHOLDER_PREFIX}${i}`).join(',');
    const returningSql = `${tail[1]}${tail[2]}${returned}INTO ${placeholders}`;
    const bound = interpolate ? this.bindStaticSql(returningSql, scope) : { sql: returningSql, cursor: written };
    const outcome = this.host.runSqlReturning!(bound.sql, bound.cursor);
    this.sqlStatementExecuted = true;
    this.sqlRowCount = outcome.affectedRows;
    this.sqlFound = this.sqlRowCount > 0;
    const columns = expressions.map((_, i) => `COLUMN${i}`);
    if (bulk) { this.fillBulkTargets(targets as AssignTarget[], columns, outcome.returned, scope); return; }
    if (outcome.returned.length > 1) throw new PlsqlException('TOO_MANY_ROWS', 1422, 'ORA-01422: exact fetch returns more than requested number of rows');
    if (outcome.returned.length === 1) targets.forEach((t, i) => this.execAssign(t as AssignTarget, outcome.returned[0][i] ?? null, scope));
  }

  private execSql(sql: string, cursor?: StaticCursor): void {
    const run = (): ReturnType<typeof this.host.runSql> => this.runOnServer(sql, cursor);
    const r = this.bulkRowTotal === null || this.host.runBulkRow === undefined ? run() : this.host.runBulkRow(this.bulkRowCounts.length > 0, run);
    this.sqlStatementExecuted = true;
    this.sqlRowCount = r.affectedRows ?? (r.isQuery ? r.rows.length : 0);
    if (this.bulkRowTotal !== null) {
      this.bulkRowCounts.push(this.sqlRowCount);
      this.bulkRowTotal += this.sqlRowCount;
      this.sqlRowCount = this.bulkRowTotal;
    }
    this.sqlFound = this.sqlRowCount > 0;
  }

  private runOnServer(sql: string, cursor?: StaticCursor): ReturnType<PlsqlHost['runSql']> {
    try {
      return this.host.runSql(sql, cursor);
    } catch (failure) {
      if (failure instanceof PlsqlException) failure.sqlFrames = [...failure.origin];
      throw failure;
    }
  }

  private runQuery(sql: string, cursor?: StaticCursor) {
    const r = this.runOnServer(sql, cursor);
    this.sqlStatementExecuted = true;
    this.sqlRowCount = r.isQuery ? r.rows.length : (r.affectedRows ?? 0);
    this.sqlFound = this.sqlRowCount > 0;
    return r;
  }

  private execCall(name: string, args: CallArg[], rawArgs: string, scope: Scope): void {
    const up = name.toUpperCase();

    if (up === 'NULL') return;

    if (up === 'RAISE_APPLICATION_ERROR') {
      const code = Number(this.evalExpr(args[0].value, scope));
      if (code > -20000 || code < -20999) throw new PlsqlException('USER_DEFINED', 21000, `ORA-21000: error number argument to raise_application_error of ${code} is out of range`);
      const message = String(this.evalExpr(args[1].value, scope) ?? '');
      const codeStr = code < 0 ? `ORA-${String(Math.abs(code)).padStart(5, '0')}` : `ORA-${String(code).padStart(5, '0')}`;
      const raised = new PlsqlException('USER_DEFINED', code, `${codeStr}: ${message}`, true);
      raised.replacesStack = args.length < 3 || this.evalExpr(args[2].value, scope) !== true;
      throw raised;
    }

    if (up.startsWith('DBMS_OUTPUT.')) {
      const member = up.slice('DBMS_OUTPUT.'.length);
      const arity = DBMS_OUTPUT_ARITY;
      if (arity[member] === undefined) throw new PlsqlException('USER_DEFINED', 6550, `PLS-00302: component '${member}' must be declared`);
      if (!arity[member].includes(args.length)) throw new PlsqlException('USER_DEFINED', 6550, `PLS-00306: wrong number or types of arguments in call to '${member}'`);
    }
    if (up === 'DBMS_OUTPUT.PUT_LINE') {
      this.host.putLine(this.toText(args.length ? this.evalExpr(args[0].value, scope) : ''));
      return;
    }
    if (up === 'DBMS_OUTPUT.PUT') {
      this.host.put(this.toText(args.length ? this.evalExpr(args[0].value, scope) : ''));
      return;
    }
    if (up === 'DBMS_OUTPUT.NEW_LINE') { this.host.putLine(''); return; }
    if (up === 'DBMS_OUTPUT.DISABLE') { this.host.setOutputBuffer?.(false); return; }
    if (up === 'DBMS_OUTPUT.ENABLE') { this.host.setOutputBuffer?.(true, args.length ? Math.max(2000, Number(this.evalExpr(args[0].value, scope))) : undefined); return; }
    if (up === 'DBMS_OUTPUT.GET_LINE' && this.host.takeOutputLines !== undefined) {
      const [line] = this.host.takeOutputLines(1);
      const lineTarget = this.exprToTarget(args[0].value);
      const statusTarget = args[1] === undefined ? null : this.exprToTarget(args[1].value);
      if (lineTarget) this.execAssign(lineTarget, line ?? null, scope);
      if (statusTarget) this.execAssign(statusTarget, line === undefined ? 1 : 0, scope);
      return;
    }
    if (up === 'DBMS_OUTPUT.GET_LINES' && this.host.takeOutputLines !== undefined) {
      const taken = this.host.takeOutputLines(Number(this.evalExpr(args[1].value, scope)));
      const collection = new PlsqlCollection('DBMS_OUTPUT.CHARARR', 'assoc', null, false);
      collection.initialized = true;
      taken.forEach((line, index) => collection.entries.set(index + 1, line));
      const linesTarget = this.exprToTarget(args[0].value);
      const countTarget = this.exprToTarget(args[1].value);
      if (linesTarget) this.execAssign(linesTarget, collection, scope);
      if (countTarget) this.execAssign(countTarget, taken.length, scope);
      return;
    }

    if (this.callUtlFile(up, args, scope).handled || this.callUtlNetwork(up, args, scope).handled
      || callSchedulerCalendar(this.host.schedulerCalendar, up, args, this.packageCallSite(scope)).handled || callDbmsSession(this.host.session, up, args, this.packageCallSite(scope)).handled || callDbmsJob(this.host.jobQueue, up, args, this.packageCallSite(scope)).handled || callDbmsSqltune(this.host.advisor, up, args, this.packageCallSite(scope)).handled || callDbmsSpace(this.host.space, up, args, this.packageCallSite(scope)).handled
      || this.callDbmsSql(up, args, scope).handled) return;

    if (up.startsWith('DBMS_LOB.') && this.execLobProc(up.slice('DBMS_LOB.'.length), args, scope)) return;

    if (this.tryCollectionMethodStmt(name, args, scope)) return;

    const local = scope.findSubprogram(up);
    if (local && !local.decl.isFunction) {
      this.callLocalSubprogram(local.decl, local.scope, args, scope);
      return;
    }

    const unit = this.host.lookupUnit(up);
    if (unit && unit.type === 'FUNCTION') {
      throw new PlsqlException('USER_DEFINED', 6550, `PLS-00221: '${up}' is not a procedure or is undefined`);
    }
    if (unit && unit.type === 'PROCEDURE') {
      this.callStoredUnit(unit, args, scope);
      return;
    }

    const pkgMember = this.resolvePackageMember(up);
    if (pkgMember) {
      this.callPackageSubprogram(pkgMember.handle, pkgMember.member, args, scope);
      return;
    }

    if (this.host.callBuiltin(up, this.bindStaticSql(rawArgs, scope).sql, this.callingUnit(), (parameter, position, value) => {
      const given = args.find(({ name: named }) => named?.toUpperCase() === parameter) ?? (args[position]?.name === null ? args[position] : undefined);
      if (given !== undefined) this.packageCallSite(scope).assign(given, value);
    })) return;

    throw new PlsqlException('USER_DEFINED', 6550, oracleError(ORACLE_ERRORS.PLS_00201, up.split('.').slice(0, 2).join('.')));
  }

  // ── User-defined packages ─────────────────────────────────────────

  /** Candidate (package, member) splits for a dotted reference. */
  private packageCandidates(name: string): { pkg: string; member: string }[] {
    const parts = name.toUpperCase().split('.');
    if (parts.length === 2) return [{ pkg: parts[0], member: parts[1] }];
    if (parts.length === 3) return [{ pkg: `${parts[0]}.${parts[1]}`, member: parts[2] }];
    return [];
  }

  private resolvePackageMember(name: string): { handle: PackageRuntimeHandle; member: string } | null {
    if (!this.host.resolvePackage) return null;
    for (const c of this.packageCandidates(name)) {
      const handle = this.host.resolvePackage(c.pkg);
      if (handle) return { handle, member: c.member };
    }
    return null;
  }

  /**
   * The package's session instance scope, built lazily on first
   * reference: declarations run in order (spec first, then body — the
   * body's implementations shadow the spec's forward declarations),
   * then the body's one-shot initialization block. A recompiled package
   * discards existing state, exactly like real Oracle.
   */
  private packageInstanceScope(handle: PackageRuntimeHandle): Scope {
    const st = handle.state;
    if (st.scope && st.version !== handle.version) {
      st.scope = null;
      throw new PlsqlException(
        'USER_DEFINED', 4068,
        'ORA-04068: existing state of packages has been discarded\n'
        + `ORA-04061: existing state of package "${handle.qualifiedName}" has been invalidated`,
        false,
      );
    }
    if (st.scope) return st.scope as Scope;
    const scope = new Scope(null);
    // Registered before the init block runs so members the block calls
    // can resolve their own package without re-instantiating it.
    st.scope = scope;
    st.version = handle.version;
    try {
      for (const d of handle.declarations) this.declare(d, scope);
      if (handle.initBody.length || handle.initHandlers.length) {
        this.execBlock(
          { kind: 'block', declarations: [], body: handle.initBody, handlers: handle.initHandlers },
          scope,
        );
      }
    } catch (e) {
      st.scope = null; // failed instantiation must leave no state behind
      throw e;
    }
    return scope;
  }

  private requirePublicMember(handle: PackageRuntimeHandle, member: string): void {
    if (!handle.publicNames.has(member)) {
      throw new PlsqlException('USER_DEFINED', 6550, `PLS-00302: component '${member}' must be declared`);
    }
  }

  private missingBodyError(handle: PackageRuntimeHandle): PlsqlException {
    if (handle.invalidBody) {
      const refusal = oracleError(ORACLE_ERRORS.ORA_04063, 'package body', handle.qualifiedName);
      return new PlsqlException('USER_DEFINED', oracleErrorCode(refusal), `${refusal}\n${oracleError(ORACLE_ERRORS.ORA_06508, handle.qualifiedName)}`, false);
    }
    return new PlsqlException(
      'USER_DEFINED', 4067,
      `ORA-04067: not executed, package body "${handle.qualifiedName}" does not exist\n`
      + `ORA-06508: PL/SQL: could not find program unit being called: "${handle.qualifiedName}"`,
      false,
    );
  }

  private callPackageSubprogram(
    handle: PackageRuntimeHandle, member: string, args: CallArg[], callerScope: Scope,
  ): PlsqlValue {
    this.requirePublicMember(handle, member);
    // A bodiless package cannot deliver any subprogram: fail before
    // instantiating, so no session state lingers from the failed call
    // (otherwise creating the body afterwards would raise a spurious
    // ORA-04068 on the first successful call).
    if (!handle.hasBody && handle.declarations.some(d => d.kind === 'subprogram' && d.name === member)) {
      throw this.missingBodyError(handle);
    }
    const scope = this.packageInstanceScope(handle);
    const sub = scope.findSubprogram(member);
    if (!sub) {
      throw new PlsqlException('USER_DEFINED', 6550, `PLS-00302: component '${member}' must be declared`);
    }
    // Forward declaration without an implementation: the spec promises
    // the member but no body delivers it.
    if (!sub.decl.block) throw this.missingBodyError(handle);
    return this.inUnitContext({ unit: handle.qualifiedName, lineOf: handle.lineOf }, () => this.callLocalSubprogram(sub.decl, sub.scope, args, callerScope, handle.owner));
  }

  /** Non-call reference `pkg.x`: public variable, constant, or no-arg function. */
  private readPackageMember(handle: PackageRuntimeHandle, member: string): PlsqlValue {
    this.requirePublicMember(handle, member);
    const scope = this.packageInstanceScope(handle);
    const slot = scope.findSlot(member);
    if (slot) return slot.value;
    const sub = scope.findSubprogram(member);
    if (sub && sub.decl.isFunction) {
      if (!sub.decl.block) throw this.missingBodyError(handle);
      return this.inUnitContext({ unit: handle.qualifiedName, lineOf: handle.lineOf }, () => this.callLocalSubprogram(sub.decl, sub.scope, [], scope));
    }
    throw new PlsqlException('USER_DEFINED', 6550, `PLS-00302: component '${member}' must be declared`);
  }

  /** Static dotted name of an expression (`a.b.c`), or null if not one. */
  private staticName(e: Expr): string | null {
    if (e.kind === 'ident') return e.name.toUpperCase();
    if (e.kind === 'member') {
      const base = this.staticName(e.object);
      return base ? `${base}.${e.name.toUpperCase()}` : null;
    }
    return null;
  }

  /**
   * Bridge for SQL-level scalar calls on package functions
   * (SELECT pkg.fn(…) FROM dual) with pre-evaluated argument values.
   */
  callPackageFunction(handle: PackageRuntimeHandle, member: string, argValues: Scalar[], argNames: (string | null)[] = []): PlsqlValue {
    const args: CallArg[] = argValues.map((v, i) => ({ name: argNames[i] ?? null, value: scalarToExpr(v) }));
    return this.callPackageSubprogram(handle, member, args, new Scope(null));
  }

  private callLocalSubprogram(decl: SubprogramDecl, defScope: Scope, args: CallArg[], callerScope: Scope, definer: string | null = null): PlsqlValue {
    const callScope = defScope.child();
    const outBindings: { param: import('./PlsqlAst').ParamDecl; target: AssignTarget }[] = [];
    const positional = args.filter(a => !a.name).length;
    const unknownName = args.some(a => a.name && !decl.params.some(p => p.name === a.name));
    const missing = decl.params.some((p, i) => !p.init && !args.some(a => a.name === p.name) && !(i < positional));
    if (positional > decl.params.length || unknownName || missing) {
      throw new PlsqlException('USER_DEFINED', 6550, `PLS-00306: wrong number or types of arguments in call to '${decl.name.toUpperCase()}'`);
    }
    decl.params.forEach((p, i) => {
      const arg = args.find(a => a.name === p.name) ?? (args[i] && !args[i].name ? args[i] : undefined);
      if ((p.mode === 'OUT' || p.mode === 'IN OUT') && arg && (arg.value.kind === 'num' || arg.value.kind === 'str')) {
        throw new PlsqlException('USER_DEFINED', 6550, `PLS-00363: expression '${arg.value.value}' cannot be used as an assignment target`);
      }
      let v: PlsqlValue;
      if (p.mode === 'OUT') v = this.defaultForType(p.type, callScope);
      else if (arg) v = this.evalExpr(arg.value, callerScope);
      else if (p.init) v = this.evalExpr(p.init, callScope);
      else v = null;
      const formal = this.formalType(p.type, callScope);
      if (arg?.value.kind === 'cell') v = this.cellAs(v, formal.name);
      callScope.declareVar(p.name, { type: formal, value: this.coerceToType(v, formal, callScope), constant: false });
      if ((p.mode === 'OUT' || p.mode === 'IN OUT') && arg && arg.value.kind === 'ident') {
        outBindings.push({ param: p, target: { kind: 'ident', name: arg.value.name } });
      } else if ((p.mode === 'OUT' || p.mode === 'IN OUT') && arg) {
        const t = this.exprToTarget(arg.value);
        if (t) outBindings.push({ param: p, target: t });
      }
    });
    let returnVal: PlsqlValue = null;
    const block = decl.block;
    if (block) {
      this.underRightsOf(definer, () => {
        try {
          try {
            this.execBlock(block, callScope);
            if (decl.returnType !== null) throw new PlsqlException('USER_DEFINED', 6503, 'ORA-06503: PL/SQL: Function returned without value', false);
          } catch (sig) {
            if (!(sig instanceof ReturnSignal)) throw sig;
            returnVal = decl.returnType !== null ? this.coerceToType(sig.value, decl.returnType, callScope) : sig.value;
          }
        } catch (sig) { this.recordFrame(sig); throw sig; }
      });
    }
    for (const ob of outBindings) {
      const slot = callScope.findSlot(ob.param.name);
      if (slot) this.execAssign(ob.target, slot.value, callerScope);
    }
    return returnVal;
  }

  private underRightsOf(definer: string | null, run: () => void): void {
    if (definer === null || this.host.withRightsOf === undefined) run();
    else this.host.withRightsOf(definer, run);
  }

  private exprToTarget(e: Expr): AssignTarget | null {
    if (e.kind === 'ident') return { kind: 'ident', name: e.name };
    if (e.kind === 'member') { const o = this.exprToTarget(e.object); return o ? { kind: 'member', object: o, name: e.name } : null; }
    if (e.kind === 'index') { const b = this.exprToTarget(e.collection); return b ? { kind: 'index', base: b, index: e.index } : null; }
    return null;
  }

  /**
   * Bridge for SQL-level scalar calls (SELECT pkg.fn(…) FROM dual):
   * evaluate a stored FUNCTION with pre-evaluated argument values.
   */
  callStoredFunction(unit: import('./PlsqlValue').StoredUnitLike, argValues: Scalar[], argNames: (string | null)[] = []): PlsqlValue {
    const args: CallArg[] = argValues.map((v, i) => ({ name: argNames[i] ?? null, value: scalarToExpr(v) }));
    return this.callStoredUnit(unit, args, new Scope(null));
  }

  private callStoredUnit(unit: import('./PlsqlValue').StoredUnitLike, args: CallArg[], scope: Scope): PlsqlValue {
    const sub = this.parseUnit(unit);
    if (!sub) return null;
    const callerScope = scope;
    const callScope = new Scope(null);
    callScope.subprograms.set(unit.name.toUpperCase().split('.').pop()!, sub);
    const lineOf = (relative: number) => absoluteLineOf(unit, relative);
    const definer = unit.authid === 'CURRENT_USER' ? null : unit.schema;
    return this.inUnitContext(unit.type === 'PROCEDURE' || unit.type === 'FUNCTION' ? { unit: `${unit.schema}.${unit.name}`, lineOf } : null, () => this.callLocalSubprogram(sub, callScope, args, callerScope, definer));
  }

  private readonly unitContexts: ({ unit: string; lineOf: (relative: number) => number } | null)[] = [];

  private inUnitContext<T>(context: { unit: string; lineOf: (relative: number) => number } | null, run: () => T): T {
    this.unitContexts.push(context);
    try { return run(); } finally { this.unitContexts.pop(); }
  }

  private callingUnit(): string | null {
    return this.unitContexts[this.unitContexts.length - 1]?.unit ?? null;
  }

  private backtraceAt(line: number): string {
    const context = this.unitContexts[this.unitContexts.length - 1];
    return context ? backtraceLine(context.unit, context.lineOf(line)) : backtraceLine(null, line);
  }

  private recordFrame(failure: unknown): void {
    if (!(failure instanceof PlsqlException) || this.unitContexts[this.unitContexts.length - 1] === null) return;
    failure.leaveUnit(line => this.backtraceAt(line));
  }

  private unitCache = new WeakMap<object, SubprogramDecl | null>();

  private parseUnit(unit: import('./PlsqlValue').StoredUnitLike): SubprogramDecl | null {
    const cached = this.unitCache.get(unit);
    if (cached !== undefined) return cached;
    const src = buildSubprogramSource(unit);
    try {
      const block = parsePlsql(`DECLARE ${src} BEGIN NULL; END;`);
      const found = block.declarations.find(d => d.kind === 'subprogram') as SubprogramDecl | undefined;
      const decl = found ?? null;
      this.unitCache.set(unit, decl);
      return decl;
    } catch {
      this.unitCache.set(unit, null);
      return null;
    }
  }

  private tryCollectionMethodStmt(name: string, args: CallArg[], scope: Scope): boolean {
    const dot = name.lastIndexOf('.');
    if (dot < 0) return false;
    const baseName = name.substring(0, dot);
    const method = name.substring(dot + 1).toUpperCase();
    const slot = scope.findSlot(baseName);
    if (!slot || !(slot.value instanceof PlsqlCollection)) return false;
    const coll = slot.value;
    switch (method) {
      case 'DELETE': {
        if (args.length === 0) coll.entries.clear();
        else if (args.length === 1) coll.entries.delete(coll.key(this.evalExpr(args[0].value, scope)));
        else {
          const a = Number(this.evalExpr(args[0].value, scope));
          const b = Number(this.evalExpr(args[1].value, scope));
          for (let k = a; k <= b; k++) coll.entries.delete(k);
        }
        return true;
      }
      case 'EXTEND': {
        if (!coll.initialized) throw new PlsqlException('COLLECTION_IS_NULL', 6531, 'ORA-06531: Reference to uninitialized collection');
        const n = args.length ? Number(this.evalExpr(args[0].value, scope)) : 1;
        const start = Number(coll.last() ?? 0) + 1;
        if (coll.form === 'varray' && coll.limit !== null && start + n - 1 > coll.limit) throw new PlsqlException('SUBSCRIPT_OUTSIDE_LIMIT', 6532, 'ORA-06532: Subscript outside of limit');
        const copied = args.length > 1 ? coll.entries.get(coll.key(this.evalExpr(args[1].value, scope))) ?? null : this.emptyElement(coll, scope);
        for (let k = 0; k < n; k++) coll.entries.set(start + k, cloneValue(copied));
        return true;
      }
      case 'TRIM': {
        const n = args.length ? Number(this.evalExpr(args[0].value, scope)) : 1;
        if (n > coll.count()) throw new PlsqlException('SUBSCRIPT_BEYOND_COUNT', 6533, 'ORA-06533: Subscript beyond count');
        for (let k = 0; k < n; k++) { const last = coll.last(); if (last !== null) coll.entries.delete(last); }
        return true;
      }
    }
    return false;
  }

  evalExpr(e: Expr, scope: Scope): PlsqlValue {
    switch (e.kind) {
      case 'num': case 'cell': return e.value;
      case 'str': return e.value;
      case 'bool': return e.value;
      case 'null': return null;
      case 'ident': return this.evalIdent(e.name, scope);
      case 'attr': return e.index !== undefined ? (this.bulkRowCounts[Number(this.evalExpr(e.index, scope)) - 1] ?? 0) : this.evalAttr(e.target, e.attribute, scope);
      case 'member': return this.evalMember(e.object, e.name, scope);
      case 'index': {
        const c = this.evalExpr(e.collection, scope);
        if (c instanceof PlsqlCollection) {
          const k = c.key(this.evalExpr(e.index, scope));
          if (!c.entries.has(k)) throw this.missingElement(c, k);
          return c.entries.get(k) ?? null;
        }
        return null;
      }
      case 'unary': {
        if (e.op === 'NOT') { const v = this.evalExpr(e.operand, scope); return v === null ? null : !this.truth(v); }
        const operand = this.evalExpr(e.operand, scope);
        return operand === null ? null : -Number(operand);
      }
      case 'binary': return this.evalBinary(e.op, e.left, e.right, scope);
      case 'isnull': { const v = this.evalExpr(e.operand, scope); if (e.unique === true) return v instanceof PlsqlCollection && v.initialized ? (withoutRepeats(this.collectionValues(v), this.sameElement).length === v.count()) !== e.negated : null; if (e.empty === true) return v instanceof PlsqlCollection && v.initialized ? (v.entries.size === 0) !== e.negated : null; const isn = v === null; return e.negated ? !isn : isn; }
      case 'between': {
        const v = this.evalExpr(e.operand, scope);
        const lo = this.evalExpr(e.low, scope);
        const hi = this.evalExpr(e.high, scope);
        if (v === null || lo === null || hi === null) return null;
        const r = this.cmp(v, lo) >= 0 && this.cmp(v, hi) <= 0;
        return e.negated ? !r : r;
      }
      case 'in': {
        const v = this.evalExpr(e.operand, scope);
        if (v === null) return null;
        let found = false;
        for (const item of e.list) { if (this.eq(v, this.evalExpr(item, scope))) { found = true; break; } }
        return e.negated ? !found : found;
      }
      case 'like': {
        const v = this.evalExpr(e.operand, scope);
        const p = this.evalExpr(e.pattern, scope);
        const escape = e.escape === undefined ? undefined : this.evalExpr(e.escape, scope);
        if (v === null || p === null || escape === null) return null;
        if (escape !== undefined && Array.from(String(escape)).length !== 1) throw new PlsqlException('VALUE_ERROR', 6502, oracleError(ORACLE_ERRORS.ORA_06502, ''));
        const r = likeRegExp(String(p), escape === undefined ? null : String(escape))?.test(String(v)) ?? false;
        return e.negated ? !r : r;
      }
      case 'case': {
        if (e.selector) {
          const sel = this.evalExpr(e.selector, scope);
          for (const w of e.whens) if (this.eq(sel, this.evalExpr(w.when, scope))) return this.evalExpr(w.then, scope);
        } else {
          for (const w of e.whens) if (this.truth(this.evalExpr(w.when, scope))) return this.evalExpr(w.then, scope);
        }
        return e.elseExpr ? this.evalExpr(e.elseExpr, scope) : null;
      }
      case 'call': return this.evalCall(e.name, e.args, scope);
    }
  }

  private inSessionLanguage(message: string): string {
    return this.host.messageInSessionLanguage?.(message) ?? message;
  }

  private errorStack(): string | null {
    if (this.sqlcode === 0) return null;
    if (this.handled === null) return `${this.inSessionLanguage(this.sqlerrm)}\n`;
    const { failure, trace } = this.handled;
    const entries = failure.cause.length > 0 ? trace : failure.origin;
    return `${this.inSessionLanguage([this.sqlerrm === USER_DEFINED_SQLERRM && failure.cause.length === 0 ? this.sqlerrm : failure.message, ...entries].join('\n'))}\n`;
  }

  private errorBacktrace(): string | null {
    if (this.sqlcode === 0 || this.handled === null) return null;
    return `${this.handled.trace.filter(isBacktraceLine).join('\n')}\n`;
  }

  private evalIdent(name: string, scope: Scope): PlsqlValue {
    const up = name.toUpperCase();
    const slot = scope.findSlot(up);
    if (slot) return slot.value;
    if (up === 'SQLCODE') return this.sqlcode;
    if (up === 'SQLERRM') return this.inSessionLanguage(this.sqlerrm);
    if (up === 'SYSDATE' || up === 'SYSTIMESTAMP' || up === 'CURRENT_DATE' || up === 'CURRENT_TIMESTAMP') return this.clockDate(up);
    if (up === 'USER') return this.host.sessionUser();
    if (up === 'TRUE') return true;
    if (up === 'FALSE') return false;
    if (up === 'NULL') return null;
    const cur = scope.findCursor(up);
    if (cur) return null;
    const local = scope.findSubprogram(up);
    if (local !== undefined && local.decl.isFunction && local.decl.block) return this.callLocalSubprogram(local.decl, local.scope, [], scope);
    const unit = this.host.lookupUnit(up);
    if (unit?.type === 'FUNCTION') return this.callStoredUnit(unit, [], scope);
    const r = this.host.runSql(`SELECT ${up} FROM DUAL`);
    if (r.isQuery && r.rows.length) return r.rows[0][0];
    throw new PlsqlException('USER_DEFINED', 6550, `PLS-00201: identifier '${up}' must be declared`);
  }

  private evalAttr(target: string, attribute: string, scope: Scope): PlsqlValue {
    const up = target.toUpperCase();
    const attr = attribute.toUpperCase();
    if (up === 'SQL') {
      switch (attr) {
        case 'ROWCOUNT': return this.sqlStatementExecuted ? this.sqlRowCount : null;
        case 'FOUND': return this.sqlFound;
        case 'NOTFOUND': return this.sqlFound === null ? null : !this.sqlFound;
        case 'ISOPEN': return false;
      }
    }
    const cur = scope.findCursor(up);
    if (cur) {
      if (!cur.isOpen && attr !== 'ISOPEN') throw invalidCursor();
      switch (attr) {
        case 'ISOPEN': return cur.isOpen;
        case 'FOUND': return cur.position < 0 ? null : (cur.rows ? cur.position < cur.rows.length : false);
        case 'NOTFOUND': return cur.position < 0 ? null : (cur.rows ? cur.position >= cur.rows.length : true);
        case 'ROWCOUNT': return cur.rowCount;
      }
    } else if (CURSOR_ATTRIBUTES.has(attr) && scope.findCursorDecl(up)) {
      if (attr === 'ISOPEN') return false;
      throw invalidCursor();
    }
    const slot = scope.findSlot(up);
    if (slot && slot.value instanceof PlsqlCollection) {
      const coll = slot.value;
      if (!coll.initialized && ['COUNT', 'FIRST', 'LAST', 'LIMIT'].includes(attr)) throw new PlsqlException('COLLECTION_IS_NULL', 6531, 'ORA-06531: Reference to uninitialized collection');
      switch (attr) {
        case 'COUNT': return coll.count();
        case 'FIRST': return coll.first();
        case 'LAST': return coll.last();
        case 'LIMIT': return coll.limit;
      }
    }
    return null;
  }

  private evalMember(objExpr: Expr, name: string, scope: Scope): PlsqlValue {
    // `pkg.x` / `schema.pkg.x` where the prefix is not a local value:
    // resolve against user-defined packages before evaluating the prefix
    // (which would otherwise raise PLS-00201 on the package name).
    const prefix = this.staticName(objExpr);
    if (prefix && !scope.findSlot(prefix.split('.')[0]) && !scope.findCursor(prefix.split('.')[0])) {
      const pkgMember = this.resolvePackageMember(`${prefix}.${name}`);
      if (pkgMember) return this.readPackageMember(pkgMember.handle, pkgMember.member);
      if (prefix.toUpperCase().endsWith('DBMS_UTILITY') && name.toUpperCase() === 'FORMAT_ERROR_STACK') return this.errorStack();
      if (prefix.toUpperCase().endsWith('DBMS_UTILITY') && name.toUpperCase() === 'FORMAT_ERROR_BACKTRACE') return this.errorBacktrace();
      const constant = builtinPackageConstant(prefix, name);
      if (constant !== undefined) return constant;
      const dynamicSql = this.callDbmsSql(`${prefix}.${name}`.toUpperCase(), [], scope);
      if (dynamicSql.handled) return dynamicSql.value;
      const jobQueue = callDbmsJob(this.host.jobQueue, `${prefix}.${name}`.toUpperCase(), [], this.packageCallSite(scope));
      if (jobQueue.handled) return jobQueue.value;
      const builtin = this.readBuiltinPackageMember(`${prefix}.${name}`);
      if (builtin.found) return builtin.value;
      const unit = this.host.lookupUnit(`${prefix}.${name}`.toUpperCase());
      if (unit?.type === 'FUNCTION') return this.callStoredUnit(unit, [], scope);
    }
    const obj = this.evalExpr(objExpr, scope);
    if (obj instanceof PlsqlRecord) return obj.fields.get(name.toUpperCase())?.value ?? null;
    if (obj instanceof PlsqlCollection) {
      const m = name.toUpperCase();
      if (!obj.initialized && ['COUNT', 'FIRST', 'LAST', 'LIMIT'].includes(m)) throw new PlsqlException('COLLECTION_IS_NULL', 6531, 'ORA-06531: Reference to uninitialized collection');
      if (m === 'COUNT') return obj.count();
      if (m === 'FIRST') return obj.first();
      if (m === 'LAST') return obj.last();
      if (m === 'LIMIT') return obj.limit;
    }
    return null;
  }

  private readBuiltinPackageMember(dotted: string): { found: boolean; value: PlsqlValue } {
    try {
      const r = this.host.runSql(`SELECT ${dotted.toUpperCase()} FROM DUAL`);
      if (r.isQuery && r.rows.length) return { found: true, value: r.rows[0][0] };
    } catch {
      return { found: false, value: null };
    }
    return { found: false, value: null };
  }

  private evalCall(name: string, args: CallArg[], scope: Scope): PlsqlValue {
    const up = name.toUpperCase();
    if (!STORED_SCN_FUNCTIONS.has(up) || scope.findSubprogram(up) !== undefined) return this.valueOfCall(name, args, scope);
    try {
      return this.valueOfCall(name, args, scope);
    } catch (caught) {
      const failure = this.toPlsqlException(caught);
      if (!isBacktraceLine(failure.message.split('\n').pop()!)) failure.origin.push(backtraceLine(`SYS.${up}`, 1));
      throw failure;
    }
  }

  private valueOfCall(name: string, args: CallArg[], scope: Scope): PlsqlValue {
    const up = name.toUpperCase();

    const directSlot = scope.findSlot(up);
    if (directSlot && directSlot.value instanceof PlsqlCollection && args.length === 1) {
      const coll = directSlot.value;
      const k = coll.key(this.evalExpr(args[0].value, scope));
      if (!coll.entries.has(k)) throw this.missingElement(coll, k);
      return coll.entries.get(k) ?? null;
    }

    if (up === 'DBMS_LOB.ISOPEN' && args.length === 1 && args[0].value.kind === 'ident') return this.openLobs.has(args[0].value.name.toUpperCase()) ? 1 : 0;
    const colMethod = this.tryCollectionMethodExpr(name, args, scope);
    if (colMethod.handled) return colMethod.value;

    const xmlValue = this.xmlRoutineCall(up, args, scope);
    if (xmlValue !== undefined) return xmlValue;

    const ct = this.findCollectionType(scope, up);
    if (ct) {
      const coll = new PlsqlCollection(up, ct.form === 'varray' ? 'varray' : 'table', ct.limit);
      if (coll.limit !== null && args.length > coll.limit) throw new PlsqlException('SUBSCRIPT_OUTSIDE_LIMIT', 6532, 'ORA-06532: Subscript outside of limit');
      args.forEach((a, idx) => coll.entries.set(idx + 1, this.collectionElement(coll, this.evalExpr(a.value, scope), scope)));
      return coll;
    }

    const local = scope.findSubprogram(up);
    if (local && local.decl.isFunction) {
      return this.callLocalSubprogram(local.decl, local.scope, args, scope);
    }

    if (this.host.objectType?.(up) !== undefined) return this.objectFrom(up, args.map(a => this.evalExpr(a.value, scope)), scope)!;

    const evaluated = () => args.map(a => this.evalExpr(a.value, scope));
    const builtin = this.callBuiltinFunction(up, args, scope);
    if (builtin.handled) return builtin.value;

    const unit = this.host.lookupUnit(up);
    if (unit && unit.type === 'FUNCTION') {
      return this.callStoredUnit(unit, args, scope);
    }

    const pkgMember = this.resolvePackageMember(up);
    if (pkgMember) {
      return this.callPackageSubprogram(pkgMember.handle, pkgMember.member, args, scope);
    }

    const utlFile = this.callUtlFile(up, args, scope);
    if (utlFile.handled) return utlFile.value;
    const answered = this.callUtlNetwork(up, args, scope);
    if (answered.handled) return answered.value;
    const session = callDbmsSession(this.host.session, up, args, this.packageCallSite(scope));
    if (session.handled) return session.value;
    const jobQueue = callDbmsJob(this.host.jobQueue, up, args, this.packageCallSite(scope));
    if (jobQueue.handled) return jobQueue.value;
    const advised = callDbmsSqltune(this.host.advisor, up, args, this.packageCallSite(scope));
    if (advised.handled) return advised.value;
    const space = callDbmsSpace(this.host.space, up, args, this.packageCallSite(scope));
    if (space.handled) return space.value;
    const dynamicSql = this.callDbmsSql(up, args, scope);
    if (dynamicSql.handled) return dynamicSql.value;

    const argLits = evaluated().map(v => this.toSqlLiteral(v)).join(', ');
    const r = this.withoutSqlCallFrame(() => this.host.runSql(`SELECT ${up}(${argLits}) FROM DUAL`));
    if (r.isQuery && r.rows.length) return r.rows[0][0];
    throw new PlsqlException('USER_DEFINED', 6550, `PLS-00201: identifier '${up}' must be declared`);
  }

  private withoutSqlCallFrame<T>(run: () => T): T {
    try {
      return run();
    } catch (failure) {
      if (failure instanceof Error) failure.message = failure.message.replace(/(\nORA-06512: at "SYS\.\w+", line \d+)\nORA-06512: at line 1$/, '$1');
      throw failure;
    }
  }

  private xmlRoutineCall(up: string, args: CallArg[], scope: Scope): PlsqlValue | undefined {
    const values = (): CellValue[] => args.map(argument => this.toCellArgument(this.evalExpr(argument.value, scope), true));
    if (up === 'XMLTYPE' || up === 'XMLTYPE.CREATEXML') return args.length === 0 ? undefined : xmlRoutine('XMLTYPE', values()) as PlsqlValue;
    const method = up.slice(up.lastIndexOf('.') + 1);
    if (!XML_METHODS.has(method) || method === up) return undefined;
    if (up === xmlMethod(method)) return xmlRoutine(up, values()) as PlsqlValue;
    const [variable, ...fields] = up.slice(0, -method.length - 1).split('.');
    if (!scope.findSlot(variable)) return undefined;
    const receiver = this.evalExpr(fields.reduce<Expr>((object, field) => ({ kind: 'member', object, name: field }), { kind: 'ident', name: variable }), scope);
    return xmlRoutine(xmlMethod(method), [this.toCellArgument(receiver, true), ...values()]) as PlsqlValue;
  }

  private callUtlFile(name: string, args: CallArg[], scope: Scope): PackageOutcome {
    const member = /^(?:SYS\.)?UTL_FILE\.(\w+)$/.exec(name)?.[1];
    if (this.host.utlFile === undefined || member === undefined) return { handled: false };
    return new UtlFilePackage(this.host.utlFile).call(member, args, this.packageCallSite(scope));
  }

  private callUtlNetwork(name: string, args: CallArg[], scope: Scope): PackageOutcome {
    return this.host.utlNetwork === undefined ? { handled: false } : callNetworkPackage(this.host.utlNetwork, name, args, this.packageCallSite(scope));
  }

  private packageCallSite(scope: Scope): PackageCallSite {
    return {
      evaluate: argument => this.evalExpr(argument.value, scope),
      assign: (argument, value) => {
        const target = this.exprToTarget(argument.value);
        if (target) this.execAssign(target, value, scope);
      },
      text: value => this.toText(value),
      typeOf: ({ value }) => (value.kind === 'ident' ? scope.findSlot(value.name)?.type.name.toUpperCase() ?? null : null),
    };
  }

  private literalArguments(args: readonly Scalar[], names?: readonly (string | null)[]): CallArg[] {
    return args.map((value, at): CallArg => ({ name: names?.[at] ?? null, value: value === null ? { kind: 'null' } : typeof value === 'number' ? { kind: 'num', value } : { kind: 'str', value: String(value) } }));
  }

  callAdvisorFunction(name: string, args: readonly Scalar[], names?: readonly (string | null)[]): PlsqlValue {
    const outcome = callDbmsSqltune(this.host.advisor, name, this.literalArguments(args, names), this.packageCallSite(new Scope(null)));
    return outcome.handled ? outcome.value ?? null : null;
  }

  callDynamicSqlFunction(member: string, args: readonly Scalar[]): PlsqlValue {
    const given = this.literalArguments(args);
    const outcome = this.callDbmsSql(`DBMS_SQL.${member}`, given, new Scope(null));
    return outcome.handled ? outcome.value ?? null : null;
  }

  private callDbmsSql(name: string, args: CallArg[], scope: Scope): DynamicSqlOutcome {
    const member = /^(?:SYS\.)?DBMS_SQL\.(\w+)$/.exec(name)?.[1];
    if (this.host.dynamicSql === undefined || member === undefined) return { handled: false };
    const run = (sql: string, cursorText: string): ReturnType<PlsqlHost['runSql']> => this.host.runSql(sql, { text: cursorText, binds: [] });
    return new DbmsSqlPackage(this.host.dynamicSql, {
      evaluate: argument => (argument.value.kind === 'ident' ? scope.findSlot(argument.value.name)?.value ?? this.evalExpr(argument.value, scope) : this.evalExpr(argument.value, scope)),
      assign: (argument, value) => {
        const target = this.exprToTarget(argument.value);
        if (target) this.execAssign(target, value, scope);
      },
      typeOf: argument => this.declaredTypeOf(argument.value, scope),
      cursorOf: argument => (argument.value.kind === 'ident' ? scope.findCursor(argument.value.name) ?? null : null),
      text: value => this.toText(value),
      asException: failure => this.toPlsqlException(failure),
      returnResult: cursor => this.host.returnResult?.(cursor),
      runner: {
        query: run,
        dml: (sql, cursorText) => ({ affectedRows: run(sql, cursorText).affectedRows ?? 0 }),
        returning: (sql, cursorText) => this.host.runSqlReturning!(sql, { text: cursorText, binds: [] }),
        literal: value => this.toSqlLiteral(value),
      },
    }).call(member, args);
  }

  private declaredTypeOf(expression: Expr, scope: Scope): TypeRef | null {
    const target = this.exprToTarget(expression);
    if (target === null) return null;
    if (target.kind === 'ident') return this.unanchored(scope.findSlot(target.name)?.type ?? null, scope);
    if (target.kind === 'member') {
      const record = this.resolveTarget(target.object, scope);
      return record instanceof PlsqlRecord ? this.unanchored(record.fields.get(target.name)?.type ?? null, scope) : null;
    }
    const collection = this.resolveTarget(target.base, scope);
    return collection instanceof PlsqlCollection ? this.findCollectionType(scope, collection.typeName.toUpperCase())?.element ?? null : null;
  }

  private unanchored(type: TypeRef | null, scope: Scope): TypeRef | null {
    if (type === null || type.anchored?.kind !== 'TYPE') return type;
    return scope.findSlot(type.anchored.target)?.type ?? this.host.columnType?.(type.anchored.target) ?? null;
  }

  private execLobProc(member: string, args: CallArg[], scope: Scope): boolean {
    const arg = (i: number) => this.evalExpr(args[i].value, scope);
    const target = (): AssignTarget | null => this.exprToTarget(args[0].value);
    const store = (value: PlsqlValue): boolean => {
      const slot = target();
      if (slot === null) return false;
      this.execAssign(slot, value, scope);
      return true;
    };
    const lobFailure = (line: number, argument: number | null): PlsqlException => {
      const head = argument === null ? oracleError(ORACLE_ERRORS.ORA_06502, '') : oracleError(ORACLE_ERRORS.ORA_21560, argument);
      return new PlsqlException('USER_DEFINED', argument === null ? 6502 : 21560, `${head}\nORA-06512: at "SYS.DBMS_LOB", line ${line}`);
    };
    const positive = (value: PlsqlValue): boolean => value != null && Number(value) >= 1;
    if (member === 'WRITEAPPEND') {
      if (!positive(arg(1))) throw lobFailure(1163, 2);
      if (arg(2) == null) throw lobFailure(1163, null);
    }
    if (member === 'WRITE') {
      if (!positive(arg(1))) throw lobFailure(1149, 2);
      if (!positive(arg(2))) throw lobFailure(1149, 3);
      if (arg(3) == null) throw lobFailure(1149, null);
    }
    if (member === 'TRIM' && (arg(1) == null || Number(arg(1)) < 0)) throw lobFailure(1133, 2);
    const lobName = (index: number): string | null => { const expression = args[index]?.value; return expression?.kind === 'ident' ? expression.name.toUpperCase() : null; };
    if (member === 'TRIM' && Number(arg(1)) > (arg(0) == null ? 0 : String(arg(0)).length / (arg(0) instanceof RawValue ? 2 : 1))) throw new PlsqlException('USER_DEFINED', 3001, `${ORACLE_ERRORS.ORA_03001}\nORA-06512: at "SYS.DBMS_LOB", line 1133`);
    if (member === 'OPEN' || member === 'CLOSE') {
      const name = lobName(0);
      if (name !== null) { if (member === 'OPEN') this.openLobs.add(name); else this.openLobs.delete(name); }
      return true;
    }
    if (member === 'READ') {
      const requested = arg(1);
      const offset = arg(2);
      if (requested == null || offset == null) throw lobFailure(1081, null);
      if (Number(requested) < 1) throw lobFailure(1081, 2);
      if (Number(offset) < 1) throw lobFailure(1081, 3);
      const whole = arg(0) == null ? '' : String(arg(0));
      const width = arg(0) instanceof RawValue ? 2 : 1;
      if (whole.length / width < Number(offset)) throw new PlsqlException('NO_DATA_FOUND', 1403, `${ORACLE_ERRORS.ORA_01403}\nORA-06512: at "SYS.DBMS_LOB", line 1081`);
      const piece = whole.slice((Number(offset) - 1) * width, (Number(offset) - 1 + Number(requested)) * width);
      const amountTarget = this.exprToTarget(args[1].value);
      const bufferTarget = this.exprToTarget(args[3].value);
      if (amountTarget !== null) this.execAssign(amountTarget, piece.length / width, scope);
      if (bufferTarget !== null) this.execAssign(bufferTarget, arg(0) instanceof RawValue ? rawCell(piece) : piece, scope);
      return true;
    }
    if (member === 'ERASE') {
      const requested = arg(1);
      const offset = args.length > 2 ? Number(arg(2)) : 1;
      if (requested == null) throw lobFailure(786, null);
      if (Number(requested) < 1) throw lobFailure(786, 2);
      if (offset < 1) throw lobFailure(786, 3);
      const whole = arg(0) == null ? '' : String(arg(0));
      const binary = arg(0) instanceof RawValue;
      const width = binary ? 2 : 1;
      const length = whole.length / width;
      const erased = Math.max(0, Math.min(Number(requested), length - offset + 1));
      const amountTarget = this.exprToTarget(args[1].value);
      if (amountTarget !== null) this.execAssign(amountTarget, erased, scope);
      const filler = (binary ? '00' : ' ').repeat(erased);
      const rewritten = whole.slice(0, (offset - 1) * width) + filler + whole.slice((offset - 1 + erased) * width);
      const slot = this.exprToTarget(args[0].value);
      if (slot !== null) this.execAssign(slot, binary ? rawCell(rewritten) : rewritten, scope);
      return true;
    }
    if (member === 'COPY') {
      const amount = Number(arg(2));
      const destinationOffset = args.length > 3 ? Number(arg(3)) : 1;
      const sourceOffset = args.length > 4 ? Number(arg(4)) : 1;
      if (arg(2) == null || (args.length > 3 && arg(3) == null) || (args.length > 4 && arg(4) == null)) throw lobFailure(727, null);
      if (amount < 1) throw lobFailure(727, 3);
      if (destinationOffset < 1) throw lobFailure(727, 4);
      if (sourceOffset < 1) throw lobFailure(727, 5);
      const destination = arg(0) == null ? '' : String(arg(0));
      const source = arg(1) == null ? '' : String(arg(1));
      const binary = arg(0) instanceof RawValue;
      const width = binary ? 2 : 1;
      const piece = source.slice((sourceOffset - 1) * width, (sourceOffset - 1 + amount) * width);
      const padded = destination.length < (destinationOffset - 1) * width ? destination + (binary ? '00' : ' ').repeat(((destinationOffset - 1) * width - destination.length) / width) : destination;
      const rewritten = padded.slice(0, (destinationOffset - 1) * width) + piece + padded.slice((destinationOffset - 1) * width + piece.length);
      const slot = this.exprToTarget(args[0].value);
      if (slot !== null) this.execAssign(slot, binary ? rawCell(rewritten) : rewritten, scope);
      return true;
    }
    const current = arg(0);
    const binary = current instanceof RawValue;
    const unit = binary ? 2 : 1;
    const text = current == null ? '' : String(current);
    const wrap = (value: string): PlsqlValue => (binary ? rawCell(value) : value);
    switch (member) {
      case 'CREATETEMPORARY': return store('');
      case 'FREETEMPORARY': return store(null);
      case 'WRITEAPPEND': {
        const buffer = arg(2);
        const piece = String(buffer ?? '');
        return store(wrap(text + piece.slice(0, Number(arg(1)) * (buffer instanceof RawValue ? 2 : unit))));
      }
      case 'APPEND': {
        const source = args.length > 1 ? arg(1) : null;
        return store(source instanceof RawValue ? rawCell(text + String(source)) : text + String(source ?? ''));
      }
      case 'WRITE': {
        const amount = Number(arg(1));
        const offset = Number(arg(2));
        const buffer = String(arg(3) ?? '');
        const start = (offset - 1) * unit;
        const padded = text.length < start ? text + (binary ? '00' : ' ').repeat((start - text.length) / (binary ? 2 : 1)) : text;
        return store(wrap(padded.slice(0, start) + buffer.slice(0, amount * unit) + padded.slice(start + Math.min(amount * unit, buffer.length))));
      }
      case 'TRIM': return store(wrap(text.slice(0, Number(arg(1)) * unit)));
      default: return false;
    }
  }

  private tryCollectionMethodExpr(name: string, args: CallArg[], scope: Scope): { handled: boolean; value: PlsqlValue } {
    const dot = name.lastIndexOf('.');
    if (dot < 0) return { handled: false, value: null };
    const baseName = name.substring(0, dot);
    const method = name.substring(dot + 1).toUpperCase();
    const slot = scope.findSlot(baseName);
    if (!slot || !(slot.value instanceof PlsqlCollection)) return { handled: false, value: null };
    const coll = slot.value;
    if (!coll.initialized && method !== 'EXISTS') throw new PlsqlException('COLLECTION_IS_NULL', 6531, 'ORA-06531: Reference to uninitialized collection');
    switch (method) {
      case 'COUNT': return { handled: true, value: coll.count() };
      case 'FIRST': return { handled: true, value: coll.first() };
      case 'LAST': return { handled: true, value: coll.last() };
      case 'LIMIT': return { handled: true, value: coll.limit };
      case 'EXISTS': return { handled: true, value: coll.exists(coll.key(this.evalExpr(args[0].value, scope))) };
      case 'NEXT': return { handled: true, value: coll.next(coll.key(this.evalExpr(args[0].value, scope))) };
      case 'PRIOR': return { handled: true, value: coll.prior(coll.key(this.evalExpr(args[0].value, scope))) };
    }
    return { handled: false, value: null };
  }

  private callBuiltinFunction(up: string, args: CallArg[], scope: Scope): { handled: boolean; value: PlsqlValue } {
    const ev = (i: number) => this.evalExpr(args[i].value, scope);
    const num = (i: number) => Number(ev(i));
    const str = (i: number) => { const v = ev(i); return v === null ? null : this.toText(v); };
    const h = (value: PlsqlValue) => ({ handled: true, value });
    if (/(^|\.)FORMAT_ERROR_STACK$/.test(up)) return h(this.errorStack());
    if (/(^|\.)FORMAT_ERROR_BACKTRACE$/.test(up)) return h(this.errorBacktrace());
    const delegated = this.tryDelegateToSqlRegistry(up, args, scope);
    if (delegated) return delegated;
    switch (up) {
      case 'CARDINALITY': { const c = ev(0); return h(c instanceof PlsqlCollection && c.initialized ? c.count() : null); }
      case 'SET': { const c = ev(0); return h(c instanceof PlsqlCollection && c.initialized ? this.collectionLike(c, withoutRepeats(this.collectionValues(c), this.sameElement)) : null); }
      case 'ROUND': {
        if (ev(0) instanceof Date) return { handled: false, value: null };
        return h(roundNumber(num(0), args.length > 1 ? num(1) : 0));
      }
      case 'TRUNC': {
        if (ev(0) instanceof Date) return { handled: false, value: null };
        return h(truncateNumber(num(0), args.length > 1 ? num(1) : 0));
      }
      case 'TRIM': { const s = str(0); return h(s === null ? null : s.trim()); }
      case 'TO_CHAR': {
        const v = ev(0);
        if (v === null) return h(null);
        if (v instanceof Date) return { handled: false, value: null };
        if (args.length > 1) return { handled: false, value: null };
        return h(this.toText(v));
      }
      case 'TO_NUMBER': { const v = ev(0); if (v === null) return h(null); const model = args.length > 1 ? ev(1) : null; const n = model !== null && model !== undefined ? parseNumberModel(String(v), String(model)) : Number(v); if (isNaN(n)) throw new PlsqlException('VALUE_ERROR', 6502, 'ORA-06502: PL/SQL: numeric or value error: character to number conversion error'); return h(n); }
      case 'SQLCODE': return h(this.sqlcode);
      case 'SQLERRM': { return h(this.inSessionLanguage(args.length > 0 ? sqlerrmOfCode(num(0)) : this.sqlerrm)); }
      case 'SYSDATE': case 'CURRENT_DATE': return h(this.clockDate(up));
      case 'EXTRACT': {
        const source = ev(1);
        if (source === null) return h(null);
        const field = String(ev(0));
        if (typeof source === 'string') return h(extractIntervalField(source, field));
        if (!(source instanceof DateTimeValue)) return { handled: false, value: null };
        const whole = extractField(source, field);
        return h(field === 'SECOND' && whole !== null ? Number(`${whole}.${source.fraction ?? '0'}`) : whole);
      }
      case 'USER': return h(this.host.sessionUser());
      case 'MOD2': return { handled: false, value: null };
    }
    return { handled: false, value: null };
  }

  private tryDelegateToSqlRegistry(up: string, args: CallArg[], scope: Scope): { handled: boolean; value: PlsqlValue } | null {
    const preserveValues = VALUE_PRESERVING_SQL_BUILTINS.has(up);
    if (!preserveValues && !TEXTUAL_SQL_BUILTINS.has(up) && !EXTENDED_SQL_FUNCTION_NAMES.has(up)) return null;
    const impl = this.sqlFunctions.resolve(up);
    if (!impl) return null;
    const cellArgs = args.map(a => this.toCellArgument(this.evalExpr(a.value, scope), preserveValues));
    if (up === 'REMAINDER' && cellArgs[0] !== null && Number(cellArgs[1] ?? 1) === 0) throw new PlsqlException('VALUE_ERROR', 6502, 'ORA-06502: PL/SQL: numeric or value error');
    return { handled: true, value: impl(cellArgs, this.sqlFunctionContext()) as PlsqlValue };
  }

  private toCellArgument(v: PlsqlValue, preserveValue: boolean): CellValue {
    if (v instanceof PlsqlRecord || v instanceof PlsqlCollection || v === '') return null;
    if (!preserveValue && v instanceof Date) return this.toText(v);
    if (!preserveValue && typeof v === 'boolean') return this.toText(v);
    return v as CellValue;
  }

  private sqlFunctionContext(): SqlFunctionContext {
    return {
      sessionUser: this.host.sessionUser(),
      currentSchema: this.host.currentSchema(),
      compare: (a, b) => this.cmp(a as PlsqlValue, b as PlsqlValue),
      coerceDate: (value) => coerceDateValue(value),
      clockText: () => this.host.oracleClock(),
      formatDate: formatDateValue,
      metadataFunction: (name, args) => this.host.metadataText?.(name, args) ?? null,
      userId: () => (this.host.runSql('SELECT UID FROM DUAL').rows[0]?.[0] ?? null) as number | null,
      schemaExists: name => this.host.schemaExists?.(name) ?? false,
      objectVisible: (qualifier, name) => this.host.objectVisible?.(qualifier, name) ?? false,
      callOut: () => this.host.utlNetwork,
      sysGuid: () => (this.host.runSql('SELECT SYS_GUID() FROM DUAL').rows[0]?.[0] ?? null) as CellValue,
    };
  }

  private evalBinary(op: string, leftE: Expr, rightE: Expr, scope: Scope): PlsqlValue {
    if (op === 'AND') {
      const l = this.evalExpr(leftE, scope);
      if (l === false) return false;
      const r = this.evalExpr(rightE, scope);
      // l can't be false here (handled above), so only r can force FALSE
      // to dominate NULL under three-valued AND.
      if (l === null || r === null) return r === false ? false : null;
      return this.truth(l) && this.truth(r);
    }
    if (op === 'OR') {
      const l = this.evalExpr(leftE, scope);
      if (l === true) return true;
      const r = this.evalExpr(rightE, scope);
      // l can't be true here (handled above), so only r can force TRUE
      // to dominate NULL under three-valued OR.
      if (l === null || r === null) return r === true ? true : null;
      return this.truth(l) || this.truth(r);
    }
    const l = this.evalExpr(leftE, scope);
    const r = this.evalExpr(rightE, scope);
    if (op === '||') {
      const ls = l === null ? '' : this.toText(l);
      const rs = r === null ? '' : this.toText(r);
      return ls + rs;
    }
    if (op.startsWith('MULTISET ') || op === 'MEMBER OF' || op === 'SUBMULTISET OF') return this.collectionOperation(op, l, r);
    if (l instanceof PlsqlCollection && r instanceof PlsqlCollection && (op === '=' || op === '<>' || op === '!=')) {
      const same = l.initialized && r.initialized ? sameElements(this.collectionValues(l), this.collectionValues(r), this.sameElement) : null;
      return same === null || op === '=' ? same : !same;
    }
    if (['=', '<>', '!=', '<', '>', '<=', '>='].includes(op)) {
      if (l === null || r === null) return null;
      const c = this.cmp(l, r);
      switch (op) {
        case '=': return c === 0;
        case '<>': case '!=': return c !== 0;
        case '<': return c < 0;
        case '>': return c > 0;
        case '<=': return c <= 0;
        case '>=': return c >= 0;
      }
    }
    if (l === null || r === null) return null;
    const moment = dateTimeArithmetic(op, l, r) ?? combinedIntervals(op, l, r);
    if (moment !== null) return moment;
    const ln = Number(l); const rn = Number(r);
    switch (op) {
      case '+': return ln + rn;
      case '-': return ln - rn;
      case '*': return ln * rn;
      case '/': if (rn === 0) throw new PlsqlException('ZERO_DIVIDE', 1476, 'ORA-01476: divisor is equal to zero'); return ln / rn;
      case 'MOD': return moduloOf(ln, rn);
      case '**': return Math.pow(ln, rn);
    }
    return null;
  }

  private collectionValues(c: PlsqlCollection): PlsqlValue[] {
    return c.sortedKeys().map(k => c.entries.get(k) ?? null);
  }

  private readonly sameElement = (a: PlsqlValue, b: PlsqlValue): boolean => (a === null || b === null ? a === b : this.cmp(a, b) === 0);

  private collectionLike(model: PlsqlCollection, values: PlsqlValue[]): PlsqlCollection {
    const out = new PlsqlCollection(model.typeName, model.form, model.limit, model.stringKeys);
    values.forEach((value, index) => out.entries.set(out.key(index + 1), value));
    return out;
  }

  private collectionOperation(op: string, l: PlsqlValue, r: PlsqlValue): PlsqlValue {
    if (op === 'MEMBER OF') {
      if (l === null || !(r instanceof PlsqlCollection) || !r.initialized) return null;
      return containsElement(this.collectionValues(r), l, (left, right) => (left === null || right === null ? null : this.sameElement(left, right)));
    }
    if (!(l instanceof PlsqlCollection) || !(r instanceof PlsqlCollection) || !l.initialized || !r.initialized) return null;
    const [left, right] = [this.collectionValues(l), this.collectionValues(r)];
    if (op === 'SUBMULTISET OF') return includesElements(right, left, this.sameElement);
    const [, kind, quantifier] = op.split(' ');
    return this.collectionLike(l, combinedElements(kind as MultisetOperation, quantifier === 'DISTINCT', left, right, this.sameElement));
  }

  private cmp(a: PlsqlValue, b: PlsqlValue): number {
    if (a instanceof Date || b instanceof Date) {
      const kind = a instanceof DateTimeValue ? a.kind : b instanceof DateTimeValue ? b.kind : 'DATE';
      const [ta, tb] = [a, b].map(side => { const moment = side instanceof DateTimeValue ? side : this.toDateTime(side, kind); return moment instanceof DateTimeValue ? moment.nanoseconds() : 0n; });
      return ta < tb ? -1 : ta > tb ? 1 : 0;
    }
    const intervals = comparedIntervals(a, b);
    if (intervals !== null) return intervals;
    if (typeof a === 'number' || typeof b === 'number') {
      const na = Number(a); const nb = Number(b);
      if (!isNaN(na) && !isNaN(nb)) return na < nb ? -1 : na > nb ? 1 : 0;
    }
    const sa = this.toText(a); const sb = this.toText(b);
    return sa < sb ? -1 : sa > sb ? 1 : 0;
  }

  private eq(a: PlsqlValue, b: PlsqlValue): boolean {
    if (a === null || b === null) return false;
    return this.cmp(a, b) === 0;
  }

  private truth(v: PlsqlValue): boolean {
    return v === true;
  }

  private toDateTime(value: PlsqlValue, kind: DateTimeKind): PlsqlValue {
    if (value instanceof DateTimeValue) return value.as(kind);
    if (value instanceof Date) return DateTimeValue.ofCell(value, kind);
    if (typeof value !== 'string') return value;
    return DateTimeValue.ofCell(this.host.parseDateTime?.(value, kind) ?? value, kind);
  }

  private cellAs(value: PlsqlValue, typeName: string | undefined): PlsqlValue {
    const kind = typeName === undefined ? null : dateTimeKindOf(typeName);
    return kind !== null && (value instanceof Date || isFullCellText(value)) ? DateTimeValue.ofCell(value, kind) : value;
  }

  private clockDate(name: string): Date {
    const clock = this.host.oracleClock();
    const text = name === 'SYSDATE' ? clock.sysdate
      : name === 'CURRENT_DATE' ? clock.currentDate
      : name === 'SYSTIMESTAMP' ? clock.systimestamp
      : clock.currentTimestamp;
    return DateTimeValue.ofCell(text, name === 'SYSDATE' || name === 'CURRENT_DATE' ? 'DATE' : 'TIMESTAMP WITH TIME ZONE') ?? new Date(Number.NaN);
  }

  private toText(v: PlsqlValue): string {
    if (v === null) return '';
    if (v === true) return 'TRUE';
    if (v === false) return 'FALSE';
    if (v instanceof Date) return this.host.formatDate?.(v) ?? v.toISOString();
    if (typeof v === 'number') return this.numberToText(v);
    return String(v);
  }

  private numberToText(n: number): string {
    return this.host.numberText?.(n) ?? String(n);
  }

  private auditedValue(value: PlsqlValue): string | null {
    if (value === null || value instanceof PlsqlRecord || value instanceof PlsqlCollection) return null;
    if (value instanceof Date) return `${value.getUTCMonth() + 1}/${value.getUTCDate()}/${value.getUTCFullYear()} ${value.getUTCHours()}:${value.getUTCMinutes()}:${value.getUTCSeconds()}`;
    return typeof value === 'number' ? this.numberToText(value) : String(value);
  }

  private toSqlLiteral(v: PlsqlValue): string {
    if (v === null) return 'NULL';
    if (typeof v === 'number') return String(v);
    if (typeof v === 'boolean') return v ? '1' : '0';
    if (v instanceof DateTimeValue) return v.sqlLiteral();
    if (v instanceof Date) return `TO_DATE('${v.toISOString().slice(0, 19).replace('T', ' ')}','YYYY-MM-DD HH24:MI:SS')`;
    if (v instanceof PlsqlRecord) return this.host.objectType?.(v.typeName) === undefined ? 'NULL' : `${v.typeName}(${[...v.fields.values()].map(field => this.toSqlLiteral(field.value)).join(', ')})`;
    if (v instanceof PlsqlCollection) return v.initialized && this.host.collectionType?.(v.typeName) !== undefined ? `${v.typeName}(${this.collectionValues(v).map(value => this.toSqlLiteral(value)).join(', ')})` : 'NULL';
    return `'${String(v).replace(/'/g, "''")}'`;
  }

  private namesAnAlias(sql: string, at: number): boolean {
    const before = sql.slice(0, at).trimEnd();
    if (/[)'"]$/.test(before)) return true;
    const word = /[\w$#]+$/.exec(before)?.[0].toUpperCase();
    if (word === undefined) return false;
    return /^\d/.test(word) || word === 'AS' || word === 'END' || !(this.isSqlKeyword(word) || WORDS_BEFORE_A_VALUE.has(word));
  }

  private bindStaticSql(sql: string, scope: Scope): BoundStaticSql {
    const columns = this.host.statementColumns?.(sql);
    let listed = this.columnListOffsets.get(sql);
    if (listed === undefined) {
      listed = this.host.columnListOffsets?.(sql) ?? new Set<number>();
      this.columnListOffsets.set(sql, listed);
    }
    let namedInSql = this.standaloneNames.get(sql);
    if (namedInSql === undefined) {
      namedInSql = standaloneSqlNames(sql);
      this.standaloneNames.set(sql, namedInSql);
    }
    const pieces: StaticSqlPiece[] = [];
    let out = '';
    let plain = '';
    const keep = (text: string): void => { out += text; plain += text; };
    const binds: (string | null)[] = [];
    const emitValue = (value: PlsqlValue, piece: StaticSqlPiece): void => {
      binds.push(this.auditedValue(value));
      emit(this.toSqlLiteral(value), piece);
    };
    const emit = (executed: string, piece: StaticSqlPiece): void => {
      out += executed;
      if (plain) { pieces.push({ kind: 'text', text: plain }); plain = ''; }
      pieces.push(piece);
    };
    let i = 0;
    const n = sql.length;
    while (i < n) {
      const c = sql[i];
      if (c === "'" || c === '"') {
        const end = quotedEnd(sql, i);
        const quotedName = sql.slice(i + 1, end - 1);
        const variable = c === '"' && OPERAND_EXPECTED.test(sql.slice(0, i)) && !/^\s*(?:\.|\(|=>)/.test(sql.slice(end)) && !listed.has(i) && columns?.has(quotedName.toUpperCase()) !== true
          ? scope.findSlot(quotedName) : undefined;
        if (variable) {
          emitValue(variable.value, { kind: this.hostBindSlots.has(variable) ? 'hostBind' : 'variable', key: quotedName.toUpperCase() });
          i = end;
          continue;
        }
        emit(sql.slice(i, end), { kind: 'verbatim', text: sql.slice(i, end) });
        i = end;
        continue;
      }
      if (c === '/' && sql[i + 1] === '*') {
        const close = sql.indexOf('*/', i + 2);
        const end = close < 0 ? n : close + 2;
        const comment = sql.slice(i, end);
        emit(comment, sql[i + 2] === '+' ? { kind: 'verbatim', text: comment } : { kind: 'gap' });
        i = end;
        continue;
      }
      if (c === '-' && sql[i + 1] === '-') {
        const newline = sql.indexOf('\n', i);
        const end = newline < 0 ? n : newline;
        emit(sql.slice(i, end), { kind: 'gap' });
        i = end;
        continue;
      }
      if (c === ':' || isPlaceholderVariable(c)) {
        let j = i + 1;
        let name = '';
        while (j < n && /[A-Za-z0-9_]/.test(sql[j])) { name += sql[j]; j++; }
        const slot = scope.findSlot(c === ':' ? name : `${c}${name}`);
        const returned = RETURNING_PLACEHOLDER.exec(name);
        if (slot) emitValue(slot.value, { kind: 'hostBind', key: name.toUpperCase() });
        else if (returned !== null) emit(sql.substring(i, j), { kind: 'outBind', index: Number(returned[1]) });
        else keep(sql.substring(i, j));
        i = j;
        continue;
      }
      if (/[A-Za-z_]/.test(c) && sql[i - 1] !== '.') {
        let j = i;
        let name = '';
        while (j < n && /[A-Za-z0-9_$#]/.test(sql[j])) { name += sql[j]; j++; }
        let k = j;
        while (k < n && (sql[k] === ' ' || sql[k] === '\t')) k++;
        const isQualifier = sql[k] === '.';
        const isCall = sql[k] === '(';
        const isArgumentName = sql.startsWith('=>', k);
        const slot = scope.findSlot(name);
        if (slot && !isQualifier && !isCall && !isArgumentName && !listed.has(i) && !this.isSqlKeyword(name) && columns?.has(name.toUpperCase()) !== true && !this.namesAnAlias(sql, i)) {
          emitValue(slot.value, { kind: this.hostBindSlots.has(slot) ? 'hostBind' : 'variable', key: name.toUpperCase() });
          i = j;
          continue;
        }
        const unfilled = slot?.type.anchored?.kind === 'ROWTYPE';
        if (slot && isQualifier && (slot.value instanceof PlsqlRecord || unfilled) && !namedInSql.has(name.toUpperCase())) {
          const field = /^\.\s*([A-Za-z][A-Za-z0-9_$#]*)/.exec(sql.slice(k));
          const value = field === null || !(slot.value instanceof PlsqlRecord) ? undefined : slot.value.fields.get(field[1].toUpperCase());
          if (field !== null && (value !== undefined || unfilled)) {
            emitValue(value?.value ?? null, { kind: 'variable', key: `${name}.${field[1]}`.toUpperCase() });
            i = k + field[0].length;
            continue;
          }
        }
        if (slot && isCall && slot.value instanceof PlsqlCollection && !this.isSqlKeyword(name)) {
          const open = k;
          let depth = 0; let m = open;
          while (m < n) {
            if (sql[m] === '(') depth++;
            else if (sql[m] === ')') { depth--; if (depth === 0) break; }
            m++;
          }
          if (m < n) {
            try {
              const subscript = sql.substring(open + 1, m);
              const idxExpr = PlsqlParser.parseExpression(subscript);
              const coll = slot.value;
              const idx = coll.key(this.evalExpr(idxExpr, scope));
              if (!coll.entries.has(idx)) {
                throw new PlsqlException('SUBSCRIPT_BEYOND_COUNT', 6533, 'ORA-06533: Subscript beyond count');
              }
              emitValue(coll.entries.get(idx) ?? null, { kind: 'variable', key: `${name}(${subscript.replace(/\s+/g, '')})`.toUpperCase() });
              i = m + 1;
              continue;
            } catch (e) {
              if (e instanceof PlsqlException) throw e;
            }
          }
        }
        keep(name);
        i = j;
        continue;
      }
      keep(c);
      i++;
    }
    if (plain) pieces.push({ kind: 'text', text: plain });
    const shape = `${sql}\u0000${pieces.map(piece => ('key' in piece ? `${piece.kind}:${piece.key}` : 'index' in piece ? `${piece.kind}:${piece.index}` : piece.kind)).join('\u0001')}`;
    let cursorText = this.cursorTexts.get(shape);
    if (cursorText === undefined) {
      cursorText = staticCursorText(pieces);
      this.cursorTexts.set(shape, cursorText);
    }
    return { sql: out, cursor: { text: cursorText, binds } };
  }

  private isSqlKeyword(w: string): boolean {
    return SQL_KEYWORDS.has(w.toUpperCase());
  }
}

/** Wrap a pre-evaluated scalar as a literal expression node. */
function scalarToExpr(v: Scalar): Expr {
  if (v === null || v === undefined) return { kind: 'null' };
  if (typeof v === 'number') return { kind: 'num', value: v };
  if (typeof v === 'boolean') return { kind: 'bool', value: v };
  if (v instanceof Date || isFullCellText(v) || asTypeInstance(v) !== null) return { kind: 'cell', value: v };
  return { kind: 'str', value: String(v) };
}

export { cloneValue };
