import type { ColumnMeta } from '../../engine/executor/ResultSet';
import { ORACLE_ERRORS, oracleErrorCode } from '../OracleConfig';
import { PlsqlCollection, type CursorRuntime, type PlsqlValue, type Scalar } from './PlsqlValue';
import { PlsqlException } from './PlsqlException';
import { placeholdersOf, replacePlaceholders } from './placeholders';

export type StatementKind = 'query' | 'dml' | 'block' | 'immediate' | 'other';

export interface ParsedColumn extends ColumnMeta {
  readonly internalLength?: number;
}

export interface ParsedDynamicSql {
  readonly kind: StatementKind;
  readonly functionCode: number;
  readonly columns: readonly ParsedColumn[];
}

export class DynamicParseFailure extends Error {
  constructor(message: string, readonly position: number) {
    super(message);
  }
}

export interface BlockBind {
  type: string;
  value: Scalar;
}

export interface DynamicSqlServices {
  parse(statement: string): ParsedDynamicSql;
  runBlock(source: string, binds: Map<string, BlockBind>): void;
  openCursorLimit(): number;
}

export interface StatementRunner {
  query(sql: string, cursorText: string): { rows: Scalar[][]; columns: string[]; columnMeta?: unknown[] };
  dml(sql: string, cursorText: string): { affectedRows: number };
  returning(sql: string, cursorText: string): { affectedRows: number; returned: Scalar[][] };
  literal(value: PlsqlValue): string;
}

export interface ColumnDefinition {
  readonly family: string;
  readonly size: number | null;
  readonly batch: { readonly count: number; readonly lower: number } | null;
}

export interface Bind {
  readonly family: string;
  readonly type: string;
  value: PlsqlValue;
  readonly range: readonly [number, number] | null;
}

interface DynamicCursor {
  readonly id: number;
  statement: string | null;
  parsed: ParsedDynamicSql | null;
  placeholders: ReadonlySet<string>;
  readonly binds: Map<string, Bind>;
  readonly definitions: Map<number, ColumnDefinition>;
  rows: Scalar[][] | null;
  columns: string[];
  columnMeta?: unknown[];
  position: number;
  batchStart: number;
  exhausted: boolean;
  fetchFailure: { readonly cause: unknown } | null;
}

export interface FetchedRows {
  readonly definition: ColumnDefinition;
  readonly values: readonly Scalar[];
  readonly before: number;
}

const RETURNING_TAIL = /^([\s\S]*?\bRETURN(?:ING)?\b[\s\S]+?\bINTO\b)([\s\S]*)$/i;
const BLOCK_FUNCTION_RESULT = 1;
const ROWS_WITHOUT_BATCH = 1;

export const refusal = (template: string): PlsqlException => new PlsqlException('USER_DEFINED', oracleErrorCode(template), template);

const elementsOf = (bind: Bind): PlsqlValue[] | null => {
  if (!(bind.value instanceof PlsqlCollection)) return null;
  const collection = bind.value;
  const keys = collection.sortedKeys().filter(key => bind.range === null || (Number(key) >= bind.range[0] && Number(key) <= bind.range[1]));
  return keys.map(key => collection.entries.get(key) ?? null);
};

export class DynamicSqlCursors {
  private readonly cursors = new Map<number, DynamicCursor>();
  private denied = false;
  lastRowCount = 0;
  lastErrorPosition = 0;
  lastFunctionCode = 0;

  constructor(private services: DynamicSqlServices) {}

  serveWith(services: DynamicSqlServices): void {
    this.services = services;
  }

  open(): number {
    this.refuseWhenDenied();
    if (this.cursors.size >= this.services.openCursorLimit()) throw refusal(ORACLE_ERRORS.ORA_01000_RECURSIVE);
    let id: number;
    do { id = 1 + Math.floor(Math.random() * 0x7ffffffe); } while (this.cursors.has(id));
    this.cursors.set(id, {
      id, statement: null, parsed: null, placeholders: new Set(), binds: new Map(), definitions: new Map(), rows: null, columns: [],
      position: 0, batchStart: 0, exhausted: false, fetchFailure: null,
    });
    return id;
  }

  isOpen(id: number | null): boolean {
    this.refuseWhenDenied();
    return id !== null && this.cursors.has(id);
  }

  close(id: number | null): void {
    this.cursors.delete(this.cursor(id).id);
  }

  requireAccess(): void {
    this.refuseWhenDenied();
  }

  parse(id: number | null, statement: string): void {
    const cursor = this.cursor(id);
    cursor.binds.clear();
    cursor.definitions.clear();
    cursor.rows = null;
    cursor.fetchFailure = null;
    cursor.statement = null;
    cursor.parsed = null;
    this.lastRowCount = 0;
    try {
      cursor.parsed = this.services.parse(statement);
    } catch (failure) {
      if (failure instanceof DynamicParseFailure) this.lastErrorPosition = failure.position;
      throw failure;
    }
    this.lastErrorPosition = 0;
    this.lastFunctionCode = cursor.parsed.functionCode;
    cursor.statement = statement;
    cursor.placeholders = new Set(placeholdersOf(statement));
  }

  bind(id: number | null, name: string, bind: Bind): void {
    const cursor = this.parsedCursor(id);
    const placeholder = name.replace(/^\s*:?\s*/, '').trimEnd().toUpperCase();
    if (!cursor.placeholders.has(placeholder)) throw refusal(ORACLE_ERRORS.ORA_01006);
    cursor.binds.set(placeholder, bind);
  }

  bound(id: number | null, name: string): Bind {
    const bind = this.cursor(id).binds.get(name.replace(/^\s*:?\s*/, '').trimEnd().toUpperCase());
    if (bind === undefined) throw refusal(ORACLE_ERRORS.ORA_01006);
    return bind;
  }

  define(id: number | null, position: number, definition: ColumnDefinition): void {
    const cursor = this.parsedCursor(id);
    if (position < 1 || position > cursor.parsed!.columns.length) throw refusal(ORACLE_ERRORS.ORA_01007);
    cursor.definitions.set(position, definition);
  }

  columnsOf(id: number | null): readonly ParsedColumn[] {
    const cursor = this.parsedCursor(id);
    if (cursor.parsed!.kind !== 'query') throw refusal(ORACLE_ERRORS.ORA_00900);
    return cursor.parsed!.columns;
  }

  execute(id: number | null, runner: StatementRunner): number {
    const cursor = this.parsedCursor(id);
    const missing = [...cursor.placeholders].some(name => !cursor.binds.has(name));
    if (missing) throw refusal(ORACLE_ERRORS.ORA_01008);
    this.lastFunctionCode = cursor.parsed!.functionCode;
    this.lastRowCount = 0;
    switch (cursor.parsed!.kind) {
      case 'query': return this.openRows(cursor, runner);
      case 'dml': return this.lastRowCount = this.runDml(cursor, runner);
      case 'block': return this.lastRowCount = this.runBlock(cursor);
      case 'other': runner.dml(cursor.statement!, cursor.statement!); return 0;
      default: return 0;
    }
  }

  fetch(id: number | null): number {
    const cursor = this.cursor(id);
    if (cursor.fetchFailure !== null) throw cursor.fetchFailure.cause;
    if (cursor.rows === null || cursor.exhausted) throw refusal(ORACLE_ERRORS.ORA_01002);
    const batches = [...cursor.definitions.values()].flatMap(definition => (definition.batch === null ? [] : [definition.batch.count]));
    const wanted = batches.length === 0 ? ROWS_WITHOUT_BATCH : Math.min(...batches);
    cursor.batchStart = cursor.position;
    cursor.position = Math.min(cursor.rows.length, cursor.position + wanted);
    const fetched = cursor.position - cursor.batchStart;
    cursor.exhausted = fetched === 0;
    this.lastRowCount = cursor.position;
    return fetched;
  }

  executeAndFetch(id: number | null, exact: boolean, runner: StatementRunner): number {
    this.execute(id, runner);
    const cursor = this.cursor(id);
    if (exact && cursor.rows !== null && cursor.rows.length !== 1) throw refusal(cursor.rows.length === 0 ? ORACLE_ERRORS.ORA_01403 : ORACLE_ERRORS.ORA_01422);
    return this.fetch(id);
  }

  fetchedColumn(id: number | null, position: number): FetchedRows {
    const cursor = this.cursor(id);
    const definition = cursor.definitions.get(position);
    if (definition === undefined) throw refusal(ORACLE_ERRORS.ORA_01007);
    const rows = cursor.rows?.slice(cursor.batchStart, cursor.position) ?? [];
    return { definition, values: rows.map(row => row[position - 1] ?? null), before: cursor.batchStart };
  }

  detach(id: number | null): CursorRuntime {
    const cursor = this.cursor(id);
    if (cursor.rows === null) throw refusal(ORACLE_ERRORS.ORA_01001);
    this.cursors.delete(cursor.id);
    return {
      decl: null, query: cursor.statement!, rows: cursor.rows, columns: cursor.columns, columnMeta: cursor.columnMeta,
      position: cursor.position - 1, isOpen: true, rowCount: cursor.position,
    };
  }

  adopt(runtime: CursorRuntime): number {
    const id = this.open();
    const cursor = this.cursors.get(id)!;
    const position = Math.min(runtime.position + 1, runtime.rows?.length ?? 0);
    const columns = (runtime.columnMeta ?? []) as ColumnMeta[];
    Object.assign(cursor, {
      statement: runtime.query, parsed: { kind: 'query', functionCode: this.lastFunctionCode, columns }, rows: runtime.rows ?? [], columns: runtime.columns,
      columnMeta: runtime.columnMeta, position, batchStart: position,
    });
    return id;
  }

  private openRows(cursor: DynamicCursor, runner: StatementRunner): number {
    cursor.fetchFailure = null;
    try {
      const outcome = runner.query(this.withLiterals(cursor, runner, null), cursor.statement!);
      cursor.rows = outcome.rows;
      cursor.columns = outcome.columns;
      cursor.columnMeta = outcome.columnMeta;
    } catch (failure) {
      cursor.rows = [];
      cursor.fetchFailure = { cause: failure };
    }
    cursor.position = 0;
    cursor.batchStart = 0;
    cursor.exhausted = false;
    return 0;
  }

  private runDml(cursor: DynamicCursor, runner: StatementRunner): number {
    const tail = /^\s*(?:INSERT|UPDATE|DELETE|MERGE)\b/i.test(cursor.statement!) ? RETURNING_TAIL.exec(cursor.statement!) : null;
    const outputs = tail === null ? [] : placeholdersOf(tail[2]);
    const inputs = [...cursor.binds].filter(([name]) => !outputs.includes(name));
    const lengths = inputs.flatMap(([, bind]) => { const elements = elementsOf(bind); return elements === null ? [] : [elements.length]; });
    const repetitions = lengths.length === 0 ? 1 : Math.min(...lengths);
    let affected = 0;
    const returned: Scalar[][] = [];
    for (let index = 0; index < repetitions; index++) {
      const sql = this.withLiterals(cursor, runner, index);
      if (outputs.length === 0) { affected += runner.dml(sql, cursor.statement!).affectedRows; continue; }
      const outcome = runner.returning(sql, cursor.statement!);
      affected += outcome.affectedRows;
      returned.push(...outcome.returned);
    }
    outputs.forEach((name, column) => this.receive(cursor.binds.get(name)!, returned.map(row => row[column] ?? null)));
    return affected;
  }

  private receive(bind: Bind, values: readonly Scalar[]): void {
    if (bind.value instanceof PlsqlCollection) {
      const collection = bind.value.clone();
      const lower = bind.range?.[0] ?? 1;
      collection.entries.clear();
      values.forEach((value, index) => collection.entries.set(lower + index, value));
      bind.value = collection;
      return;
    }
    if (values.length > 1) throw refusal(ORACLE_ERRORS.ORA_01427);
    if (values.length === 1) bind.value = values[0];
  }

  private runBlock(cursor: DynamicCursor): number {
    const binds = new Map([...cursor.binds].map(([name, bind]) => [name, { type: bind.type, value: bind.value as Scalar }]));
    this.services.runBlock(cursor.statement!, binds);
    for (const [name, bind] of binds) cursor.binds.get(name)!.value = bind.value;
    return BLOCK_FUNCTION_RESULT;
  }

  private withLiterals(cursor: DynamicCursor, runner: StatementRunner, index: number | null): string {
    const outputsFrom = cursor.parsed!.kind === 'dml' ? RETURNING_TAIL.exec(cursor.statement!)?.[1] : undefined;
    const literal = (name: string): string => {
      const bind = cursor.binds.get(name)!;
      const elements = elementsOf(bind);
      return runner.literal(elements === null ? bind.value : elements[index ?? 0] ?? null);
    };
    if (outputsFrom === undefined) return replacePlaceholders(cursor.statement!, literal);
    return replacePlaceholders(outputsFrom, literal) + cursor.statement!.slice(outputsFrom.length);
  }

  private parsedCursor(id: number | null): DynamicCursor {
    const cursor = this.cursor(id);
    if (cursor.parsed === null) throw refusal(ORACLE_ERRORS.ORA_01003);
    return cursor;
  }

  private cursor(id: number | null): DynamicCursor {
    this.refuseWhenDenied();
    const cursor = id === null ? undefined : this.cursors.get(id);
    if (cursor !== undefined) return cursor;
    this.denied = true;
    throw refusal(ORACLE_ERRORS.ORA_29471);
  }

  private refuseWhenDenied(): void {
    if (this.denied) throw refusal(ORACLE_ERRORS.ORA_29471);
  }
}
