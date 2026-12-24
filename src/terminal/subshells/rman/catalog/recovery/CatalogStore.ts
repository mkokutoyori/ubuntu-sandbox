import type { SqlQueryOutcome, SqlStatementOutcome } from '../../integration/IRmanOracleContext';
import { parseRmanTime } from '../../core/completedTime';
import { RMAN_ERRORS, rmanFailure } from '../../core/RmanMessages';
import type { RmanError } from '../../core/RmanError';
import type { CatalogRow, CatalogValue, ColumnShape } from './records';

export interface CatalogConnection {
  run(statement: string): SqlStatementOutcome;
  query(statement: string): SqlQueryOutcome;
}

export const CATALOG_DATE_FORMAT = 'YYYY-MM-DD HH24:MI:SS';
const WITHOUT_SYSDATE = 0;

export function catalogTime(value: CatalogValue, zone: string | undefined): number {
  return value === null ? 0 : parseRmanTime(`TO_DATE('${value}', '${CATALOG_DATE_FORMAT}')`, WITHOUT_SYSDATE, zone) ?? 0;
}

export const NEXT_KEY = 'RMAN_SEQ.NEXTVAL';
export const OWN_KEY = 'RMAN_SEQ.CURRVAL';

export class CatalogFailure extends Error {
  constructor(readonly failure: RmanError) { super(failure.message); }
}

export interface SqlExpression { readonly sql: string }

export type Assigned = CatalogValue | SqlExpression;

export function selectList(columns: readonly ColumnShape[]): string {
  return columns.map(({ name, type }) => (type === 'DATE' ? `TO_CHAR(${name}, '${CATALOG_DATE_FORMAT}') ${name}` : name)).join(', ');
}

export function rowsOf(columns: readonly ColumnShape[], answer: Extract<SqlQueryOutcome, { ok: true }>): CatalogRow[] {
  return answer.rows.map(cells => Object.fromEntries(columns.map((column, index) => [column.name, normalized(cells[index], column)])));
}

function normalized(cell: unknown, column: ColumnShape): CatalogValue {
  if (cell === null || cell === undefined || cell === '') return null;
  if (column.type === 'NUMBER') return Number(cell);
  const width = /\((\d+)\)/.exec(column.type)?.[1];
  return width === undefined ? String(cell) : String(cell).slice(0, Number(width));
}

function literal(value: Assigned, column: ColumnShape): string {
  if (value === null) return 'NULL';
  if (typeof value === 'object') return value.sql;
  if (column.type === 'NUMBER') return String(value);
  const quoted = `'${String(value).replace(/'/g, "''")}'`;
  return column.type === 'DATE' ? `TO_DATE(${quoted}, '${CATALOG_DATE_FORMAT}')` : quoted;
}

export function condition(row: Readonly<Record<string, CatalogValue>>, columns: readonly ColumnShape[]): string {
  return Object.entries(row).map(([name, value]) => {
    const column = columns.find(candidate => candidate.name === name) ?? { name, type: 'NUMBER' as const };
    return value === null ? `${name} IS NULL` : `${name} = ${literal(value, column)}`;
  }).join(' AND ');
}

export class CatalogStore {
  constructor(private readonly connection: CatalogConnection) {}

  attempt(statement: string): SqlStatementOutcome {
    return this.connection.run(statement);
  }

  execute(statement: string): void {
    const outcome = this.connection.run(statement);
    if (outcome.ok === false) throw new CatalogFailure(rmanFailure(RMAN_ERRORS.RMAN_06004_CATALOG_ERROR, outcome.error));
  }

  select(table: string, columns: readonly ColumnShape[], suffix = ''): CatalogRow[] {
    const answer = this.connection.query(`SELECT ${selectList(columns)} FROM ${table}${suffix === '' ? '' : ` ${suffix}`}`);
    if (answer.ok === false) throw new CatalogFailure(rmanFailure(RMAN_ERRORS.RMAN_06004_CATALOG_ERROR, answer.error));
    return rowsOf(columns, answer);
  }

  insert(table: string, columns: readonly ColumnShape[], values: Readonly<Record<string, Assigned>>): void {
    const given = columns.filter(column => values[column.name] !== undefined && values[column.name] !== null);
    const keyFirst = [...given].sort((a, b) => Number(isNextKey(values[b.name])) - Number(isNextKey(values[a.name])));
    this.execute(`INSERT INTO ${table} (${keyFirst.map(column => column.name).join(', ')}) VALUES (${keyFirst.map(column => literal(values[column.name], column)).join(', ')})`);
  }

  update(table: string, columns: readonly ColumnShape[], changes: Readonly<Record<string, Assigned>>, where: Readonly<Record<string, CatalogValue>>): void {
    const assignments = Object.entries(changes).map(([name, value]) => `${name} = ${literal(value, columns.find(column => column.name === name) ?? { name, type: 'NUMBER' })}`);
    this.execute(`UPDATE ${table} SET ${assignments.join(', ')} WHERE ${condition(where, columns)}`);
  }

  remove(table: string, columns: readonly ColumnShape[], where: Readonly<Record<string, CatalogValue>>): void {
    this.execute(`DELETE FROM ${table} WHERE ${condition(where, columns)}`);
  }

  currentKey(): number {
    return Number(this.select('DUAL', [{ name: OWN_KEY, type: 'NUMBER' }])[0]?.[OWN_KEY]);
  }

  insertKeyed(table: string, columns: readonly ColumnShape[], key: string, values: Readonly<Record<string, Assigned>>): number {
    this.insert(table, columns, { ...values, [key]: { sql: NEXT_KEY } });
    return this.currentKey();
  }

  commit(): void {
    this.execute('COMMIT');
  }
}

function isNextKey(value: Assigned): boolean {
  return typeof value === 'object' && value !== null && value.sql === NEXT_KEY;
}

export function differences(stored: CatalogRow, wanted: CatalogRow, columns: readonly string[]): CatalogRow {
  return Object.fromEntries(columns.filter(name => (stored[name] ?? null) !== (wanted[name] ?? null)).map(name => [name, wanted[name] ?? null]));
}
