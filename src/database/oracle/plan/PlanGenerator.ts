import { indexOwnerOf, type IndexMeta } from '../../engine/storage/BaseStorage';
import type { Expression, Statement, SelectStatement, InsertStatement, UpdateStatement, DeleteStatement,
  CreateIndexStatement, CreateTableStatement, JoinClause, OrderByItem, TableFunctionRef, TableRef, TableReference } from '../../engine/parser/ASTNode';
import { isAggregateFunction } from '../functions/aggregateFunctions';
import { conjunctsOf, predicateText } from './PredicateText';
import type { OracleStorage } from '../OracleStorage';
import type { OracleInstance } from '../OracleInstance';
import { ExecutionPlan } from './ExecutionPlan';
import { AccessPathChooser, addCosts, cpuCost, FREE, type AccessPath, type AccessRequest, type Cost } from './AccessPath';
import { OptimizerStatistics } from './OptimizerStatistics';
import { planNodes, type AccessedObject, type PlanStep } from './PlanStep';
import { planJoin, type JoinSource } from './JoinPlanner';
import { columnReference, comparisonsOf } from './Selectivity';
import { constantOf } from './PlanConstant';
import { containsQuery, mapIdentifiers, mentionedColumns, neededColumns, tablesOf, type MentionedColumns } from './StatementColumns';

const DUAL_ROW_WIDTH = 2;
const COLLECTION_ROWS = 8168;
const COLLECTION_COLUMNS = ['COLUMN_VALUE', 'PLAN_TABLE_OUTPUT'];
const COLLECTION_ROW_WIDTH = 2;
const COLLECTION_COST = 29;
const COLLECTION_EQUALITY = 0.01;
const UNKNOWN_SOURCE_ROWS = 1000;
const UNKNOWN_SOURCE_WIDTH = 100;
const FILTERED_GROUPS = 0.05;
const DATE_CONSUMERS: ReadonlySet<string> = new Set(['TO_CHAR', 'TRUNC']);

interface PlannedStatement {
  readonly step: PlanStep;
  readonly adaptive: boolean;
}

interface SourceTable {
  readonly table: TableReference;
  readonly alias: string;
  readonly outer: boolean;
}

type TableUse = 'QUERY' | 'UPDATE' | 'DELETE';

function isRownumLimit(expr: Expression): boolean {
  return expr.type === 'BinaryExpr' && (expr.operator === '<' || expr.operator === '<=')
    && expr.left.type === 'Identifier' && expr.left.table === undefined && expr.left.name.toUpperCase() === 'ROWNUM';
}

function onlyAggregates(select: SelectStatement): boolean {
  return (select.groupBy === undefined || select.groupBy.length === 0)
    && select.columns.some(({ expr }) => expr.type === 'FunctionCall' && expr.over === undefined && isAggregateFunction(expr.name.toUpperCase()));
}

function countsRowsOnly(select: SelectStatement): boolean {
  return onlyAggregates(select) && select.columns.every(({ expr }) => expr.type === 'FunctionCall' && expr.args.length === 1 && expr.args[0].type === 'Star');
}

function soleExtreme(select: SelectStatement): string | null {
  const only = select.columns.length === 1 ? select.columns[0].expr : null;
  if (only?.type !== 'FunctionCall' || only.over !== undefined || !['MIN', 'MAX'].includes(only.name.toUpperCase())) return null;
  const argument = only.args[0];
  return argument?.type === 'Identifier' ? argument.name.toUpperCase() : null;
}

function readsDummyColumn(select: SelectStatement): boolean {
  const mentions = (node: unknown): boolean => {
    if (node === null || typeof node !== 'object') return false;
    if (Array.isArray(node)) return node.some(mentions);
    const { type, name } = node as { type?: string; name?: string };
    if (type === 'Identifier' && name?.toUpperCase() === 'DUMMY') return true;
    return Object.values(node).some(mentions);
  };
  return select.columns.some((item) => item.expr.type === 'Star') || mentions([select.columns, select.where, select.groupBy, select.having, select.orderBy]);
}

function aliasOf(source: TableReference, position: number): string {
  const { alias, name } = source as { alias?: string; name?: string | readonly string[] };
  return (alias ?? (typeof name === 'string' ? name : undefined) ?? `VIEW${position}`).toUpperCase();
}

function rowLimitOf(limit: Expression): number {
  const comparison = comparisonsOf(limit)[0];
  const bound = constantOf(comparison?.value)?.scalar;
  if (typeof bound !== 'number') return Infinity;
  return Math.max(1, comparison.operator === '<' ? Math.ceil(bound) - 1 : Math.floor(bound));
}

function alreadySorted(step: PlanStep, wanted: readonly OrderByItem[]): boolean {
  const sorted = step.sortedBy;
  return sorted !== undefined && wanted.every(({ expr, direction, nullsPosition }, at) => direction === 'ASC' && nullsPosition !== 'FIRST' && columnReference(expr)?.column === sorted[at]);
}

function oneSortMore(cost: Cost): Cost {
  return addCosts(cost, cpuCost(1));
}

function startBeforeStop(condition: Expression): Expression[] {
  if (condition.type !== 'BetweenExpr' || condition.negated) return [condition];
  const { position, expr: left } = condition;
  return [{ type: 'BinaryExpr', position, operator: '>=', left, right: condition.low }, { type: 'BinaryExpr', position, operator: '<=', left, right: condition.high }];
}

export class PlanGenerator {
  private readonly statistics: OptimizerStatistics;
  private readonly paths: AccessPathChooser;

  constructor(
    private readonly storage: OracleStorage,
    instance: OracleInstance,
  ) {
    this.statistics = new OptimizerStatistics(storage, instance);
    this.paths = new AccessPathChooser(this.statistics);
  }

  generate(stmt: Statement, sqlId: string, sqlText: string, defaultSchema: string): ExecutionPlan {
    let adaptive = false;
    const settle = (planned: PlannedStatement): PlanStep => { adaptive = planned.adaptive; return planned.step; };
    const nodes = (() => {
      switch (stmt.type) {
        case 'SelectStatement': {
          const query = settle(this.planQuery(stmt, defaultSchema));
          return planNodes('SELECT STATEMENT', query, query.operation === 'UNION-ALL' ? query.cost : undefined);
        }
        case 'InsertStatement': {
          const load = settle(this.planInsert(stmt, defaultSchema));
          return planNodes('INSERT STATEMENT', load, undefined, load.children?.length === 0 ? load.width : 0);
        }
        case 'UpdateStatement': return this.planChange(stmt, 'UPDATE', defaultSchema);
        case 'DeleteStatement': return this.planChange(stmt, 'DELETE', defaultSchema);
        case 'CreateTableStatement': return planNodes('CREATE TABLE STATEMENT', stmt.asSelect === undefined ? null : settle(this.planCreateTable(stmt, stmt.asSelect, defaultSchema)));
        case 'CreateIndexStatement': return planNodes('CREATE INDEX STATEMENT', this.planCreateIndex(stmt, defaultSchema));
        default: return planNodes('SELECT STATEMENT', null);
      }
    })();
    return new ExecutionPlan({ sqlId, sqlText, nodes, adaptive });
  }

  private planQuery(select: SelectStatement, defaultSchema: string, stopKey: Expression | null = null): PlannedStatement {
    if (select.setOp?.op === 'UNION' || select.setOp?.op === 'UNION_ALL') return this.planUnion(select, defaultSchema);
    const from = select.from ?? [];
    const soleTable = from.length === 1 && !select.joins?.length && from[0].type === 'TableRef' ? from[0] : null;
    const onlyDual = soleTable?.name.toUpperCase() === 'DUAL' && (soleTable.schema ?? 'SYS').toUpperCase() === 'SYS';
    if (from.length === 0 || (onlyDual && !readsDummyColumn(select))) {
      return { step: { operation: 'FAST DUAL', rows: 1, width: 0, cost: { io: 2, cpu: 0 } }, adaptive: false };
    }
    const conjuncts = conjunctsOf(select.where);
    if (onlyDual && !select.groupBy?.length && !select.orderBy?.length) {
      const object: AccessedObject = { owner: 'SYS', name: 'DUAL', type: 'TABLE' };
      return { step: { operation: 'TABLE ACCESS', options: 'FULL', object, rows: 1, width: DUAL_ROW_WIDTH, cost: { io: 2, cpu: 0 }, filter: predicateText(conjuncts) }, adaptive: false };
    }
    const limits = conjuncts.filter(isRownumLimit);
    const remaining = conjuncts.filter((part) => !limits.includes(part));
    const mentioned = mentionedColumns(select);
    const source = soleTable === null
      ? this.planSources(select, remaining, mentioned, defaultSchema, limits[0] ?? null)
      : { step: this.keyOnlyScan(select, soleTable, remaining, defaultSchema) ?? this.tableAccess(soleTable, remaining, mentioned, defaultSchema), adaptive: false };
    return { step: this.aboveSources(select, source.step, limits, soleTable, stopKey, defaultSchema), adaptive: source.adaptive };
  }

  private aboveSources(select: SelectStatement, source: PlanStep, limits: readonly Expression[], soleTable: TableRef | null, stopKey: Expression | null, defaultSchema: string): PlanStep {
    let step = source;
    if (limits.length > 0) {
      const rows = Math.min(step.rows, rowLimitOf(limits[0]));
      step = { operation: 'COUNT', options: 'STOPKEY', rows, width: step.width, cost: step.cost, filter: predicateText(limits), children: [step] };
    }
    if (select.groupBy !== undefined && select.groupBy.length > 0) {
      const rows = this.distinctRows(select.groupBy, step.rows, soleTable, defaultSchema);
      step = { operation: 'HASH GROUP BY', rows, width: step.width, cost: oneSortMore(step.cost), children: [step] };
      if (select.having !== undefined) {
        const kept = Math.max(1, Math.round(rows * FILTERED_GROUPS));
        step = { operation: 'FILTER', rows: kept, width: step.width, cost: step.cost, filter: predicateText(conjunctsOf(select.having)), children: [step] };
      }
    } else if (onlyAggregates(select)) {
      step = { operation: 'SORT AGGREGATE', rows: 1, width: step.width, cost: step.cost, children: [step] };
    }
    if (select.distinct) {
      const rows = this.distinctRows(select.columns.map(({ expr }) => expr), step.rows, soleTable, defaultSchema);
      step = { operation: 'HASH UNIQUE', rows, width: step.width, cost: oneSortMore(step.cost), children: [step] };
    }
    if (select.orderBy && select.orderBy.length > 0 && !alreadySorted(step, select.orderBy)) {
      step = { operation: 'SORT ORDER BY', options: stopKey === null ? '' : 'STOPKEY', rows: step.rows, width: step.width, cost: oneSortMore(step.cost),
        filter: stopKey === null ? null : predicateText([stopKey]), children: [step] };
    }
    return step;
  }

  private distinctRows(keys: readonly Expression[], rows: number, table: TableRef | null, defaultSchema: string): number {
    if (table === null) return Math.max(1, Math.ceil(rows / 10));
    const distinct = keys.map((key) => {
      const reference = columnReference(key);
      return reference === null ? null : this.statistics.column(this.schemaOf(table, defaultSchema), table.name.toUpperCase(), reference.column)?.distinct ?? null;
    });
    if (distinct.includes(null)) return Math.max(1, Math.ceil(rows / 10));
    return Math.max(1, Math.min(rows, distinct.reduce<number>((product, count) => product * (count ?? 1), 1)));
  }

  private planUnion(select: SelectStatement, defaultSchema: string): PlannedStatement {
    const branches: SelectStatement[] = [];
    const operations = new Set<string>();
    for (let branch: SelectStatement | undefined = select; branch !== undefined; branch = branch.setOp?.right) {
      branches.push({ ...branch, setOp: undefined, ...(branch === select ? { orderBy: undefined } : {}) });
      if (branch.setOp !== undefined) operations.add(branch.setOp.op);
    }
    const planned = branches.map((branch) => this.planQuery(branch, defaultSchema));
    const children = planned.map(({ step }) => step);
    const rows = children.reduce((total, step) => total + step.rows, 0);
    const width = Math.max(...children.map((step) => step.width));
    let step: PlanStep = { operation: 'UNION-ALL', rows, width, cost: addCosts(...children.map(({ cost }) => cost)), children };
    if (operations.has('UNION')) step = { operation: 'SORT UNIQUE', rows, width, cost: oneSortMore(step.cost), children: [step] };
    if (select.orderBy && select.orderBy.length > 0) step = { operation: 'SORT ORDER BY', rows, width, cost: oneSortMore(step.cost), children: [step] };
    return { step, adaptive: planned.some(({ adaptive }) => adaptive) };
  }

  private keyOnlyScan(select: SelectStatement, table: TableRef, conjuncts: readonly Expression[], defaultSchema: string): PlanStep | null {
    const extreme = conjuncts.length === 0 ? soleExtreme(select) : null;
    if (extreme === null) return null;
    const schema = this.schemaOf(table, defaultSchema);
    const index = this.statistics.usableIndexes(schema, table.name.toUpperCase()).find(({ columns }) => columns[0] === extreme);
    if (index === undefined) return null;
    return {
      operation: 'INDEX', options: 'FULL SCAN (MIN/MAX)', object: { owner: index.owner, name: index.name, type: 'INDEX' },
      rows: 1, width: this.statistics.column(schema, table.name.toUpperCase(), extreme)?.length ?? 1, cost: { io: index.levels + 1, cpu: 0 },
    };
  }

  private primaryKeyIndex(schema: string, table: string): IndexMeta | null {
    const key = this.storage.getTableMeta(schema, table.toUpperCase())?.constraints.find((constraint) => constraint.type === 'PRIMARY_KEY');
    if (key === undefined) return null;
    const columns = key.columns.map((column) => column.toUpperCase()).join(',');
    return this.storage.getIndexes(schema, table.toUpperCase()).find((index) => index.columns.map((column) => column.toUpperCase()).join(',') === columns) ?? null;
  }

  private planSources(select: SelectStatement, where: readonly Expression[], mentioned: MentionedColumns, defaultSchema: string, stopKey: Expression | null): PlannedStatement {
    const joins = select.joins ?? [];
    const tables: SourceTable[] = [
      ...(select.from ?? []).map((table, at) => ({ table, alias: aliasOf(table, at), outer: false })),
      ...joins.map((join, at) => ({ table: join.table, alias: aliasOf(join.table, (select.from?.length ?? 0) + at), outer: join.joinType === 'LEFT' })),
    ];
    if (tables.length === 1) {
      const only = tables[0].table;
      if (only.type === 'SubqueryTableRef') {
        const inner = this.planQuery(only.query, defaultSchema, stopKey);
        return { step: { operation: 'VIEW', rows: inner.step.rows, width: inner.step.width, cost: inner.step.cost, filter: predicateText(where), children: [inner.step] }, adaptive: inner.adaptive };
      }
      if (only.type === 'TableFunctionRef') return { step: this.collectionSource(only, where, mentioned, stopKey), adaptive: false };
      return { step: this.unknownSource(), adaptive: false };
    }
    const owner = this.columnOwners(tables, defaultSchema);
    const qualify = (part: Expression, outerAlias: string | null): Expression => mapIdentifiers(part, (identifier) => {
      const table = identifier.table?.toUpperCase() ?? owner(identifier.name.toUpperCase());
      return table === null ? identifier : { ...identifier, table, ...(table === outerAlias ? { outerJoin: true } : {}) };
    });
    const joined = joins.flatMap((join, at) => {
      const right = tables[(select.from?.length ?? 0) + at];
      return this.joinConditions(join, right, tables, defaultSchema).map((part) => qualify(part, right.outer ? right.alias : null));
    });
    const predicates = this.withDerivedConstants([...where.map((part) => qualify(part, null)), ...joined], tables);
    const local = (alias: string): Expression[] => predicates.filter((part) => !containsQuery(part) && tablesOf(part).size === 1 && tablesOf(part).has(alias));
    const sources = tables.map((source) => this.joinSource(source, local(source.alias), mentioned, defaultSchema));
    return planJoin(sources, predicates.filter((part) => !containsQuery(part) && tablesOf(part).size > 1));
  }

  private joinConditions(join: JoinClause, right: SourceTable, tables: readonly SourceTable[], defaultSchema: string): readonly Expression[] {
    if (join.on !== undefined) return conjunctsOf(join.on);
    const shared = join.using ?? (join.natural || join.joinType === 'NATURAL' ? this.columnsOf(right.table, defaultSchema).filter((column) => this.columnsOf(tables[0].table, defaultSchema).includes(column)) : []);
    const position = join.position;
    return shared.map((name): Expression => ({
      type: 'BinaryExpr', operator: '=', position,
      left: { type: 'Identifier', position, table: tables[0].alias, name }, right: { type: 'Identifier', position, table: right.alias, name },
    }));
  }

  private withDerivedConstants(predicates: readonly Expression[], tables: readonly SourceTable[]): Expression[] {
    const outer = new Set(tables.filter((table) => table.outer).map(({ alias }) => alias));
    const constants = predicates.flatMap((part) => comparisonsOf(part)
      .filter(({ subject, operator, value }) => operator === '=' && columnReference(subject) !== null && constantOf(value) !== null)
      .map(({ subject, value }) => ({ column: columnReference(subject), value })));
    return predicates.map((part) => {
      for (const { subject, operator, value } of comparisonsOf(part)) {
        const [target, known] = [columnReference(subject), columnReference(value)];
        if (operator !== '=' || target === null || known === null || (known.table !== null && outer.has(known.table) && !outer.has(target.table ?? ''))) continue;
        const constant = constants.find(({ column }) => column?.table === known.table && column?.column === known.column);
        if (constant !== undefined) return { type: 'BinaryExpr', operator: '=', position: part.position, left: subject, right: constant.value };
      }
      return part;
    });
  }

  private columnOwners(tables: readonly SourceTable[], defaultSchema: string): (column: string) => string | null {
    const columns = tables.map(({ alias, table }) => ({ alias, names: this.columnsOf(table, defaultSchema) }));
    return (column) => columns.find(({ names }) => names.includes(column))?.alias ?? null;
  }

  private columnsOf(table: TableReference, defaultSchema: string): string[] {
    if (table.type !== 'TableRef') return [];
    return this.storage.getTableMeta(this.schemaOf(table, defaultSchema), table.name.toUpperCase())?.columns.map(({ name }) => name.toUpperCase()) ?? [];
  }

  private joinSource({ table, alias, outer }: SourceTable, conjuncts: readonly Expression[], mentioned: MentionedColumns, defaultSchema: string): JoinSource {
    if (table.type !== 'TableRef') {
      const inner = table.type === 'SubqueryTableRef' ? this.planQuery(table.query, defaultSchema).step : null;
      const alone: PlanStep = table.type === 'TableFunctionRef' ? this.collectionSource(table, conjuncts, mentioned) : inner === null ? this.unknownSource()
        : { operation: 'VIEW', rows: inner.rows, width: inner.width, cost: inner.cost, filter: predicateText(conjuncts), children: [inner] };
      return { alias, outer, alone, path: () => null, step: () => alone, distinct: () => alone.rows };
    }
    const request = this.request(table, alias, conjuncts, mentioned, defaultSchema);
    const step = (path: AccessPath): PlanStep => this.accessStep(request, path);
    return {
      alias, outer, step, alone: step(this.paths.choose(request)),
      path: (probes) => this.paths.choose({ ...request, probes }),
      distinct: (column) => this.statistics.column(request.schema, request.table, column)?.distinct ?? this.statistics.table(request.schema, request.table).rows,
    };
  }

  private collectionSource(source: TableFunctionRef, conjuncts: readonly Expression[], mentioned: MentionedColumns, stopKey: Expression | null = null): PlanStep {
    const wanted = stopKey === null ? COLLECTION_ROWS : Math.min(COLLECTION_ROWS, rowLimitOf(stopKey));
    const rows = Math.max(1, Math.round(wanted * COLLECTION_EQUALITY ** conjuncts.length));
    const filter = predicateText(conjuncts)?.replace(/(?:"[^"]+"\.)?"(?:COLUMN_VALUE|PLAN_TABLE_OUTPUT)"/g, 'VALUE(KOKBF$)') ?? null;
    const estimate = { rows, width: mentioned.all || mentioned.starredTables.size > 0 || COLLECTION_COLUMNS.some((name) => mentioned.byName.has(name)) ? COLLECTION_ROW_WIDTH : 0, cost: { io: 1 + Math.ceil(((COLLECTION_COST - 1) * wanted) / COLLECTION_ROWS), cpu: 0 }, filter };
    const [first, second] = source.name.map(part => part.toUpperCase());
    if (first !== 'DBMS_XPLAN') return { operation: 'COLLECTION ITERATOR', options: 'CONSTRUCTOR FETCH', ...estimate };
    return { operation: 'COLLECTION ITERATOR', options: 'PICKLER FETCH', object: { owner: 'SYS', name: second, type: 'PROCEDURE' }, ...estimate };
  }

  private unknownSource(): PlanStep {
    return { operation: 'VIEW', rows: UNKNOWN_SOURCE_ROWS, width: UNKNOWN_SOURCE_WIDTH, cost: { io: 1, cpu: 0 } };
  }

  private schemaOf(table: TableRef, defaultSchema: string): string {
    return (table.schema ?? defaultSchema).toUpperCase();
  }

  private request(table: TableRef, alias: string, conjuncts: readonly Expression[], mentioned: MentionedColumns, defaultSchema: string): AccessRequest {
    const schema = this.schemaOf(table, defaultSchema);
    const name = table.name.toUpperCase();
    const tableColumns = this.columnsOf(table, defaultSchema);
    return { schema, table: name, conjuncts, tableColumns, neededColumns: neededColumns(mentioned, alias, tableColumns) };
  }

  private tableAccess(table: TableRef, conjuncts: readonly Expression[], mentioned: MentionedColumns, defaultSchema: string): PlanStep {
    const request = this.request(table, aliasOf(table, 0), conjuncts, mentioned, defaultSchema);
    return this.accessStep(request, this.paths.choose(request));
  }

  private widthOf({ schema, table, neededColumns: needed }: AccessRequest): number {
    const { rowLength } = this.statistics.table(schema, table);
    if (needed === null) return rowLength;
    return [...needed].reduce((sum, column) => sum + (this.statistics.column(schema, table, column)?.length ?? 0), 0);
  }

  private accessStep(request: AccessRequest, path: AccessPath, use: TableUse = 'QUERY'): PlanStep {
    const { schema, table } = request;
    const text = (parts: readonly Expression[]): string | null => predicateText(parts.map((part) => this.withConversions(part, schema, table)));
    const width = this.widthOf(request);
    const target: AccessedObject = { owner: schema, name: table, type: 'TABLE' };
    const whole = this.storage.getTableMeta(schema, table)?.external === undefined ? 'TABLE ACCESS' : 'EXTERNAL TABLE ACCESS';
    if (path.index === null) return { operation: whole, options: 'FULL', object: target, rows: path.rows, width, cost: path.cost, filter: text(path.filter) };
    const options = { UNIQUE: 'UNIQUE SCAN', RANGE: 'RANGE SCAN', 'FAST FULL': 'FAST FULL SCAN', WHOLE: 'FULL SCAN' }[path.kind as Exclude<AccessPath['kind'], 'FULL'>];
    const direct = path.covering || (use !== 'QUERY' && path.filter.length === 0);
    const index: PlanStep = {
      operation: 'INDEX', options, object: { owner: path.index.owner, name: path.index.name, type: path.index.unique ? 'INDEX (UNIQUE)' : 'INDEX' }, rows: direct ? path.rows : path.indexRows, width,
      cost: path.indexCost, access: text(path.access.flatMap(startBeforeStop)), filter: direct ? text(path.filter) : null,
    };
    const sortedBy = path.index.columns.slice(path.access.filter((part) => comparisonsOf(part).some(({ operator, value }) => operator === '=' && columnReference(value) === null)).length);
    if (direct) return { ...index, ...(path.kind === 'FAST FULL' ? {} : { sortedBy }) };
    return {
      operation: 'TABLE ACCESS', options: path.kind === 'UNIQUE' ? 'BY INDEX ROWID' : 'BY INDEX ROWID BATCHED', object: target,
      rows: path.rows, width, cost: path.cost, filter: text(path.filter), children: [index],
    };
  }

  private withConversions(part: Expression, schema: string, table: string): Expression {
    const typeOf = (expr: Expression): string => {
      const column = columnReference(expr)?.column;
      return this.storage.getTableMeta(schema, table)?.columns.find(({ name }) => name.toUpperCase() === column)?.dataType.baseType.toUpperCase() ?? '';
    };
    const converted = (node: unknown): unknown => {
      if (node === null || typeof node !== 'object' || node instanceof Date) return node;
      if (Array.isArray(node)) return node.map(converted);
      const expr = node as Expression;
      if (expr.type === 'SelectStatement' as string) return node;
      if (expr.type === 'FunctionCall' && DATE_CONSUMERS.has(expr.name.toUpperCase()) && expr.args.length > 0 && typeOf(expr.args[0]) === 'DATE') {
        const [first, ...others] = expr.args;
        return { ...expr, args: [{ type: 'FunctionCall', name: 'INTERNAL_FUNCTION', args: [first], position: expr.position }, ...others] };
      }
      const comparison = comparisonsOf(expr).find(({ subject, value }) => value.type === 'BindVariable' && typeOf(subject) === 'NUMBER');
      if (comparison !== undefined && expr.type === 'BinaryExpr') {
        const asNumber = (side: Expression): Expression => (side === comparison.value ? { type: 'FunctionCall', name: 'TO_NUMBER', args: [side], position: side.position } : side);
        return { ...expr, left: asNumber(expr.left), right: asNumber(expr.right) };
      }
      return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, converted(value)]));
    };
    return converted(part) as Expression;
  }

  private planInsert(insert: InsertStatement, defaultSchema: string): PlannedStatement {
    const object: AccessedObject = { owner: this.schemaOf(insert.table, defaultSchema), name: insert.table.name.toUpperCase(), type: 'TABLE' };
    const query = insert.query === undefined ? null : this.planQuery(insert.query, defaultSchema);
    return {
      step: { operation: 'LOAD TABLE CONVENTIONAL', object, rows: 1, width: this.statistics.rowLength(object.owner, object.name) ?? UNKNOWN_SOURCE_WIDTH, cost: { io: 1, cpu: 0 }, children: query === null ? [] : [query.step] },
      adaptive: query?.adaptive ?? false,
    };
  }

  private planChange(change: UpdateStatement | DeleteStatement, operation: 'UPDATE' | 'DELETE', defaultSchema: string) {
    const schema = this.schemaOf(change.table, defaultSchema);
    const conjuncts = conjunctsOf(change.where);
    const read = mentionedColumns([change.where, change.type === 'UpdateStatement' ? change.assignments.map(({ column }) => ({ type: 'Identifier', name: column })) : []]);
    const request = this.request(change.table, aliasOf(change.table, 0), conjuncts, read, defaultSchema);
    const path = this.paths.choose({ ...request, indexUse: conjuncts.length === 0 ? 'NONE' : 'LOCATE' });
    const access = this.accessStep(request, path, operation);
    const key = operation === 'DELETE' && conjuncts.length === 0 ? this.primaryKeyIndex(schema, change.table.name) : null;
    const body: PlanStep = key === null ? access
      : { operation: 'INDEX', options: 'FULL SCAN', object: { owner: indexOwnerOf(key, schema), name: key.name, type: 'INDEX' }, rows: path.rows, width: 0, cost: { io: 1, cpu: 0 } };
    const object: AccessedObject = { owner: schema, name: change.table.name.toUpperCase(), type: 'TABLE' };
    return planNodes(`${operation} STATEMENT`, { operation, object, rows: path.rows, width: body.width, cost: FREE, children: [body] }, key === null ? path.cost : body.cost);
  }

  private planCreateTable(create: CreateTableStatement, query: SelectStatement, defaultSchema: string): PlannedStatement {
    const { step, adaptive } = this.planQuery(query, defaultSchema);
    const object: AccessedObject = { owner: (create.schema ?? defaultSchema).toUpperCase(), name: create.name.toUpperCase(), type: 'TABLE' };
    const gathering: PlanStep = { operation: 'OPTIMIZER STATISTICS GATHERING', rows: step.rows, width: step.width, cost: step.cost, children: [step] };
    return { step: { operation: 'LOAD AS SELECT', object, rows: step.rows, width: step.width, cost: step.cost, children: [gathering] }, adaptive };
  }

  private planCreateIndex(create: CreateIndexStatement, defaultSchema: string): PlanStep {
    const schema = (create.tableSchema ?? defaultSchema).toUpperCase();
    const columns = mentionedColumns(create.columns.map(({ name }) => ({ type: 'Identifier', name })));
    const table: TableRef = { type: 'TableRef', position: create.position, schema, name: create.table };
    const request: AccessRequest = { ...this.request(table, create.table.toUpperCase(), [], columns, defaultSchema), indexUse: 'NONE' };
    const scan = this.accessStep(request, this.paths.choose(request));
    const sorted: PlanStep = { operation: 'SORT CREATE INDEX', rows: scan.rows, width: scan.width, cost: scan.cost, children: [scan] };
    const object: AccessedObject = { owner: (create.schema ?? defaultSchema).toUpperCase(), name: create.name.toUpperCase(), type: 'INDEX' };
    return { operation: 'INDEX', options: create.unique ? 'BUILD UNIQUE' : 'BUILD NON UNIQUE', object, rows: scan.rows, width: scan.width, cost: scan.cost, children: [sorted] };
  }
}
