/**
 * PlanGenerator — turns a parsed `Statement` AST into an
 * `ExecutionPlan` the way Oracle's CBO would.
 *
 * The simulator's planner is intentionally simple but realistic for
 * teaching: it picks an access path per table based on which columns
 * the WHERE clause references, joins via NESTED LOOPS when the
 * driving row count is < 1000 and HASH JOIN otherwise, adds
 * SORT ORDER BY / HASH GROUP BY when the SELECT carries them, and
 * estimates rows from the statistics manager (or table.rowCount as
 * a fall-back).
 *
 * The output is a flat plan list with parent/child relationships
 * encoded the same way V$SQL_PLAN does so DBMS_XPLAN can render it
 * unmodified.
 */

import { indexOwnerOf, type IndexMeta } from '../../engine/storage/BaseStorage';
import type { Expression, Statement, SelectStatement, InsertStatement, UpdateStatement, DeleteStatement,
  CreateIndexStatement, CreateTableStatement, TableRef, TableReference } from '../../engine/parser/ASTNode';
import { isAggregateFunction } from '../functions/aggregateFunctions';
import { conjunctsOf, predicateText } from './PredicateText';
import type { OracleStorage } from '../OracleStorage';
import type { OracleInstance } from '../OracleInstance';
import { ExecutionPlan, hasNoCost, hasNoEstimate, PlanNode, type PlanOperation } from './ExecutionPlan';

/** Cost coefficients used to scale estimates — tuned to match what
 *  a small Oracle 19c database returns on similar queries. */
const COST_FULL_SCAN_PER_BLOCK = 1;
const COST_INDEX_RANGE_PER_ROW = 0.5;
const COST_INDEX_UNIQUE = 1;
const COST_NESTED_LOOP_OVERHEAD = 2;
const COST_HASH_JOIN_OVERHEAD = 4;
const BLOCKS_PER_ROW = 1 / 8;
const NESTED_LOOP_THRESHOLD_ROWS = 1000;
const ROW_WIDTH = 100;
const DUAL_ROW_WIDTH = 2;

interface PlannedIndex {
  readonly owner: string;
  readonly name: string;
  readonly columns: string[];
  readonly unique: boolean;
  readonly fullKeyEquality: boolean;
}

const STATEMENT_ROWS_DEFAULT = 1;

interface AccessedObject {
  readonly owner: string;
  readonly name: string;
  readonly type: 'TABLE' | 'INDEX';
}

interface StepEstimate {
  readonly rows: number;
  readonly cost: number;
  readonly width?: number;
}

interface StepPredicates {
  readonly access?: string | null;
  readonly filter?: string | null;
}

class PlanBuilder {
  readonly nodes: PlanNode[] = [];

  add(parent: PlanNode | null, operation: PlanOperation, options: string, object: AccessedObject | null,
    { rows, cost, width = ROW_WIDTH }: StepEstimate, { access = null, filter = null }: StepPredicates = {}): PlanNode {
    const position = parent === null ? 0 : 1 + this.nodes.filter((node) => node.parentId === parent.id).length;
    const node = new PlanNode(
      this.nodes.length, parent?.id ?? null, position, parent === null ? 0 : parent.depth + 1, operation, options,
      object?.owner ?? null, object?.name ?? null, object?.type ?? null, Math.round(cost), rows, rows * width,
      Math.max(1, Math.round(cost * 1000)), Math.round(cost), access, filter, null,
    );
    this.nodes.push(node);
    return node;
  }

  settleRoot(): void {
    const root = this.nodes[0];
    const estimated = this.nodes.find((node) => node !== root && !hasNoEstimate(node));
    if (estimated === undefined) return;
    const costed = this.nodes.find((node) => node !== root && !hasNoEstimate(node) && !hasNoCost(node)) ?? estimated;
    this.nodes[0] = new PlanNode(root.id, root.parentId, root.position, root.depth, root.operation, root.options,
      root.objectOwner, root.objectName, root.objectType, costed.cost, estimated.cardinality, estimated.bytes,
      root.cpuCost, root.ioCost, root.accessPredicates, root.filterPredicates, root.projection);
  }
}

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

export class PlanGenerator {
  constructor(
    private readonly storage: OracleStorage,
    private readonly instance: OracleInstance,
  ) {}

  /** Build an execution plan for the given statement. */
  generate(stmt: Statement, sqlId: string, sqlText: string, defaultSchema: string): ExecutionPlan {
    const plan = new PlanBuilder();
    switch (stmt.type) {
      case 'SelectStatement': this.planSelect(plan, stmt, defaultSchema); break;
      case 'InsertStatement': this.planInsert(plan, stmt, defaultSchema); break;
      case 'UpdateStatement': this.planChange(plan, stmt, 'UPDATE', defaultSchema); break;
      case 'DeleteStatement': this.planChange(plan, stmt, 'DELETE', defaultSchema); break;
      case 'CreateTableStatement': this.planCreateTable(plan, stmt, defaultSchema); break;
      case 'CreateIndexStatement': this.planCreateIndex(plan, stmt, defaultSchema); break;
      default: plan.add(null, 'SELECT STATEMENT', '', null, { rows: 1, cost: 1 }); break;
    }
    plan.settleRoot();
    return new ExecutionPlan({ sqlId, sqlText, nodes: plan.nodes });
  }

  private statement(plan: PlanBuilder, operation: PlanOperation): PlanNode {
    return plan.add(null, operation, '', null, { rows: STATEMENT_ROWS_DEFAULT, cost: 1 });
  }

  // ── SELECT planning ─────────────────────────────────────────────

  private planSelect(plan: PlanBuilder, select: SelectStatement, defaultSchema: string): void {
    this.planQuery(plan, this.statement(plan, 'SELECT STATEMENT'), select, defaultSchema);
  }

  private planQuery(plan: PlanBuilder, above: PlanNode, select: SelectStatement, defaultSchema: string, stopKey: Expression | null = null): void {
    if (select.setOp?.op === 'UNION' || select.setOp?.op === 'UNION_ALL') {
      this.planUnion(plan, above, select, defaultSchema);
      return;
    }
    const from = select.from ?? [];
    const soleTable = from.length === 1 && !select.joins?.length && from[0].type === 'TableRef' ? from[0] : null;
    const onlyDual = soleTable?.name.toUpperCase() === 'DUAL' && (soleTable.schema ?? 'SYS').toUpperCase() === 'SYS';
    if (from.length === 0 || (onlyDual && !readsDummyColumn(select))) {
      plan.add(above, 'FAST DUAL', '', null, { rows: 1, cost: 2 });
      return;
    }
    if (onlyDual && !select.groupBy?.length && !select.orderBy?.length) {
      const wanted = conjunctsOf(select.where);
      plan.add(above, 'TABLE ACCESS', 'FULL', { owner: 'SYS', name: 'DUAL', type: 'TABLE' }, { rows: 1, cost: 2, width: DUAL_ROW_WIDTH }, { filter: wanted.length === 0 ? null : predicateText(wanted) });
      return;
    }

    const baseRows = this.estimateRowsFor(from[0], defaultSchema);
    const conjuncts = conjunctsOf(select.where);
    const limits = conjuncts.filter(isRownumLimit);
    const remaining = conjuncts.filter((part) => !limits.includes(part));
    const grouped = (select.groupBy?.length ?? 0) > 0;
    const finalRows = grouped ? Math.max(1, Math.ceil(baseRows / 10)) : baseRows;
    let parent = above;
    if (select.orderBy && select.orderBy.length > 0) {
      parent = plan.add(parent, 'SORT ORDER BY', stopKey === null ? '' : 'STOPKEY', null,
        { rows: finalRows, cost: baseRows * Math.max(1, Math.log2(baseRows)) }, { filter: stopKey === null ? null : predicateText([stopKey]) });
    }
    if (select.distinct) parent = plan.add(parent, 'HASH UNIQUE', '', null, { rows: finalRows, cost: baseRows });
    if (grouped) {
      if (select.having !== undefined) parent = plan.add(parent, 'FILTER', '', null, { rows: finalRows, cost: baseRows }, { filter: predicateText(conjunctsOf(select.having)) });
      parent = plan.add(parent, 'HASH GROUP BY', '', null, { rows: finalRows, cost: baseRows });
    } else if (onlyAggregates(select)) {
      parent = plan.add(parent, 'SORT AGGREGATE', '', null, { rows: 1, cost: baseRows, ...(countsRowsOnly(select) && remaining.length === 0 ? { width: 0 } : {}) });
    }
    if (limits.length > 0) parent = plan.add(parent, 'COUNT', 'STOPKEY', null, { rows: finalRows, cost: baseRows }, { filter: predicateText(limits) });
    if (soleTable !== null) {
      if (remaining.length > 0 || !this.planKeyOnlyScan(plan, parent, select, soleTable, baseRows, defaultSchema)) {
        this.planTableAccess(plan, parent, soleTable, baseRows, remaining, defaultSchema, 'QUERY');
      }
      return;
    }
    this.planJoins(plan, parent, [...from, ...(select.joins ?? []).map((join) => join.table)], conjuncts, defaultSchema, limits[0] ?? null);
  }

  private planUnion(plan: PlanBuilder, above: PlanNode, select: SelectStatement, defaultSchema: string): void {
    const branches: SelectStatement[] = [];
    const operations = new Set<string>();
    for (let branch: SelectStatement | undefined = select; branch !== undefined; branch = branch.setOp?.right) {
      branches.push({ ...branch, setOp: undefined, ...(branch === select ? { orderBy: undefined } : {}) });
      if (branch.setOp !== undefined) operations.add(branch.setOp.op);
    }
    const rows = branches.reduce((total, branch) => total + (branch.from?.[0] === undefined ? 1 : this.estimateRowsFor(branch.from[0], defaultSchema)), 0);
    const sorted = select.orderBy && select.orderBy.length > 0 ? plan.add(above, 'SORT ORDER BY', '', null, { rows, cost: rows }) : above;
    const unique = operations.has('UNION') ? plan.add(sorted, 'SORT UNIQUE', '', null, { rows, cost: rows }) : sorted;
    const union = plan.add(unique, 'UNION-ALL', '', null, { rows, cost: rows });
    for (const branch of branches) this.planQuery(plan, union, branch, defaultSchema);
  }

  private planKeyOnlyScan(plan: PlanBuilder, parent: PlanNode, select: SelectStatement, table: TableRef, rows: number, defaultSchema: string): boolean {
    const schema = (table.schema ?? defaultSchema).toUpperCase();
    const extreme = soleExtreme(select);
    const key = countsRowsOnly(select) ? this.primaryKeyIndex(schema, table.name)
      : extreme === null ? null : this.storage.getIndexes(schema, table.name.toUpperCase()).find((index) => index.columns[0]?.toUpperCase() === extreme) ?? null;
    if (key === null) return false;
    const index: AccessedObject = { owner: indexOwnerOf(key, schema), name: key.name, type: 'INDEX' };
    if (extreme === null) plan.add(parent, 'INDEX', 'FULL SCAN', index, { rows, cost: 1, width: 0 });
    else plan.add(parent, 'INDEX', 'FULL SCAN (MIN/MAX)', index, { rows: 1, cost: 1 });
    return true;
  }

  private primaryKeyIndex(schema: string, table: string): IndexMeta | null {
    const key = this.storage.getTableMeta(schema, table.toUpperCase())?.constraints.find((constraint) => constraint.type === 'PRIMARY_KEY');
    if (key === undefined) return null;
    const columns = key.columns.map((column) => column.toUpperCase()).join(',');
    return this.storage.getIndexes(schema, table.toUpperCase()).find((index) => index.columns.map((column) => column.toUpperCase()).join(',') === columns) ?? null;
  }

  private planJoins(plan: PlanBuilder, above: PlanNode, sources: readonly TableReference[], where: readonly Expression[], defaultSchema: string, stopKey: Expression | null): void {
    const access = (parent: PlanNode, source: TableReference): void => {
      if (source.type === 'TableRef') {
        this.planTableAccess(plan, parent, source, this.estimateRowsFor(source, defaultSchema), where, defaultSchema, 'JOIN');
      } else if (source.type === 'SubqueryTableRef') {
        const view = plan.add(parent, 'VIEW', '', null, { rows: this.estimateRowsFor(source, defaultSchema), cost: 1 });
        this.planQuery(plan, view, source.query, defaultSchema, sources.length === 1 ? stopKey : null);
      }
    };
    let leftRows = this.estimateRowsFor(sources[0], defaultSchema);
    let parent = above;
    if (sources.length === 1) access(parent, sources[0]);
    for (let at = 1; at < sources.length; at++) {
      const rightRows = this.estimateRowsFor(sources[at], defaultSchema);
      const useHash = leftRows >= NESTED_LOOP_THRESHOLD_ROWS;
      const rows = Math.min(leftRows, rightRows);
      const join = plan.add(parent, useHash ? 'HASH JOIN' : 'NESTED LOOPS', '', null,
        { rows, cost: leftRows + rightRows + (useHash ? COST_HASH_JOIN_OVERHEAD : COST_NESTED_LOOP_OVERHEAD) });
      if (at === 1) access(join, sources[0]);
      access(join, sources[at]);
      leftRows = rows;
      parent = join;
    }
  }

  private planTableAccess(plan: PlanBuilder, parent: PlanNode, table: TableRef, rows: number, where: readonly Expression[], defaultSchema: string, use: 'QUERY' | 'JOIN' | 'CHANGE' | 'REMOVAL'): void {
    const schema = (table.schema ?? defaultSchema).toUpperCase();
    const name = table.name.toUpperCase();
    const target: AccessedObject = { owner: schema, name, type: 'TABLE' };
    const usable = where.map((part) => this.findIndexForPredicate(schema, name, part)).filter((index) => index !== null);
    const found = usable.length === 0 ? null : this.findIndexForPredicate(schema, name, where.reduce((left, right): Expression => ({ type: 'BinaryExpr', operator: 'AND', left, right }) as Expression));
    if (found === null) {
      plan.add(parent, 'TABLE ACCESS', 'FULL', target,
        { rows, cost: Math.max(2, Math.ceil(rows * BLOCKS_PER_ROW) * COST_FULL_SCAN_PER_BLOCK), ...(use === 'REMOVAL' && where.length === 0 ? { width: 0 } : {}) }, { filter: use === 'JOIN' ? null : predicateText(where) });
      return;
    }
    const uniqueScan = found.unique && found.fullKeyEquality;
    const scanRows = uniqueScan ? 1 : rows;
    const indexCost = uniqueScan ? COST_INDEX_UNIQUE : rows * COST_INDEX_RANGE_PER_ROW;
    const reachable = where.filter((part) => this.extractEqualityColumns(part).some((column) => found.columns.includes(column)));
    const residual = where.filter((part) => !reachable.includes(part));
    const estimate = { rows: scanRows, cost: uniqueScan ? indexCost : Math.max(1, Math.round(scanRows * BLOCKS_PER_ROW)) + indexCost };
    const indexParent = (use === 'CHANGE' || use === 'REMOVAL') && residual.length === 0 ? parent
      : plan.add(parent, 'TABLE ACCESS', uniqueScan || use !== 'QUERY' ? 'BY INDEX ROWID' : 'BY INDEX ROWID BATCHED', target, estimate, { filter: use === 'JOIN' ? null : predicateText(residual) });
    plan.add(indexParent, 'INDEX', uniqueScan ? 'UNIQUE SCAN' : 'RANGE SCAN', { owner: found.owner, name: found.name, type: 'INDEX' },
      { rows: scanRows, cost: indexCost }, { access: use === 'JOIN' ? null : predicateText(reachable) });
  }

  private planInsert(plan: PlanBuilder, insert: InsertStatement, defaultSchema: string): void {
    const root = this.statement(plan, 'INSERT STATEMENT');
    const load = plan.add(root, 'LOAD TABLE CONVENTIONAL', '',
      { owner: (insert.table.schema ?? defaultSchema).toUpperCase(), name: insert.table.name.toUpperCase(), type: 'TABLE' }, { rows: 1, cost: 1 });
    if (insert.query !== undefined) this.planQuery(plan, load, insert.query, defaultSchema);
  }

  private planChange(plan: PlanBuilder, change: UpdateStatement | DeleteStatement, operation: 'UPDATE' | 'DELETE', defaultSchema: string): void {
    const schema = (change.table.schema ?? defaultSchema).toUpperCase();
    const rows = this.estimateRowsFor(change.table, defaultSchema);
    const root = this.statement(plan, `${operation} STATEMENT`);
    const target = plan.add(root, operation, '', { owner: schema, name: change.table.name.toUpperCase(), type: 'TABLE' }, { rows, cost: rows });
    const key = operation === 'DELETE' && change.where === undefined ? this.primaryKeyIndex(schema, change.table.name) : null;
    if (key !== null) plan.add(target, 'INDEX', 'FULL SCAN', { owner: indexOwnerOf(key, schema), name: key.name, type: 'INDEX' }, { rows, cost: 1 });
    else this.planTableAccess(plan, target, change.table, rows, conjunctsOf(change.where), defaultSchema, operation === 'DELETE' ? 'REMOVAL' : 'CHANGE');
  }

  private planCreateTable(plan: PlanBuilder, create: CreateTableStatement, defaultSchema: string): void {
    const root = this.statement(plan, 'CREATE TABLE STATEMENT');
    if (create.asSelect === undefined) return;
    const load = plan.add(root, 'LOAD AS SELECT', '', { owner: (create.schema ?? defaultSchema).toUpperCase(), name: create.name.toUpperCase(), type: 'TABLE' }, { rows: 1, cost: 1 });
    const source = create.asSelect.from?.[0];
    const rows = source === undefined ? 1 : this.estimateRowsFor(source, defaultSchema);
    this.planQuery(plan, plan.add(load, 'OPTIMIZER STATISTICS GATHERING', '', null, { rows, cost: rows }), create.asSelect, defaultSchema);
  }

  private planCreateIndex(plan: PlanBuilder, create: CreateIndexStatement, defaultSchema: string): void {
    const tableSchema = (create.tableSchema ?? defaultSchema).toUpperCase();
    const table: TableRef = { type: 'TableRef', position: create.position, schema: tableSchema, name: create.table };
    const rows = this.estimateRowsFor(table, defaultSchema);
    const build = plan.add(this.statement(plan, 'CREATE INDEX STATEMENT'), 'INDEX', create.unique ? 'BUILD UNIQUE' : 'BUILD NON UNIQUE',
      { owner: (create.schema ?? defaultSchema).toUpperCase(), name: create.name.toUpperCase(), type: 'INDEX' }, { rows, cost: rows });
    this.planTableAccess(plan, plan.add(build, 'SORT CREATE INDEX', '', null, { rows, cost: rows }), table, rows, [], defaultSchema, 'QUERY');
  }

  // ── Estimation helpers ───────────────────────────────────────────

  private estimateRowsFor(t: TableReference, defaultSchema: string): number {
    if (t.type !== 'TableRef') return 1000;
    const schema = (t.schema ?? defaultSchema).toUpperCase();
    const name = t.name.toUpperCase();
    // Prefer the statistics manager when populated.
    const stats = this.instance.statistics?.getTableStats(schema, name);
    if (stats && stats.numRows > 0) return stats.numRows;
    const meta = this.storage.getTableMeta(schema, name);
    return meta ? Math.max(1, meta.rowCount ?? 0) : 1000;
  }

  /** Find a single-column index whose first column appears in the WHERE
   *  predicate as `col = expr` or `col IN (…)`. */
  private findIndexForPredicate(
    schema: string, table: string, where: unknown,
  ): PlannedIndex | null {
    const cols = this.extractEqualityColumns(where);
    if (cols.length === 0) return null;
    let best: PlannedIndex | null = null;
    for (const idx of this.storage.getIndexes(schema, table)) {
      if (idx.columns.length === 0) continue;
      const first = idx.columns[0].toUpperCase();
      if (!cols.includes(first)) continue;
      const fullKeyEquality = idx.columns.every(c => cols.includes(c.toUpperCase()));
      const candidate: PlannedIndex = { owner: indexOwnerOf(idx, schema), name: idx.name, columns: idx.columns.map(c => c.toUpperCase()), unique: idx.unique, fullKeyEquality };
      if (idx.unique && fullKeyEquality) return candidate;
      best = best ?? candidate;
    }
    return best;
  }

  private extractEqualityColumns(expr: unknown): string[] {
    if (!expr || typeof expr !== 'object') return [];
    const e = expr as { type?: string; operator?: string; left?: unknown; right?: unknown; name?: string };
    const out: string[] = [];
    if (e.operator === 'AND') {
      out.push(...this.extractEqualityColumns(e.left));
      out.push(...this.extractEqualityColumns(e.right));
      return out;
    }
    // Equality / IN — left side identifier is the candidate index column.
    if (e.operator === '=' || e.operator === '==' || /^(IN|=)$/i.test(e.operator ?? '')) {
      const left = e.left as { type?: string; name?: string };
      if (left && typeof left.name === 'string') out.push(left.name.toUpperCase());
    }
    return out;
  }
}
