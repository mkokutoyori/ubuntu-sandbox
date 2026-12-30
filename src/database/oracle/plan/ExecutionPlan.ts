import { hostNowDate } from '../time/OracleHostClock';
/**
 * ExecutionPlan — concrete representation of a SQL execution plan.
 *
 * Mirrors the structure of Oracle's `V$SQL_PLAN`: a flat ordered list
 * of `PlanNode` rows where parent/child relationships are encoded by
 * (id, parent_id, position, depth). Each node carries the cost and
 * cardinality estimates the optimizer would publish.
 *
 * Building a plan is the responsibility of `PlanGenerator`; this file
 * only models the result.
 */



export type PlanOperation =
  | 'SELECT STATEMENT' | 'INSERT STATEMENT' | 'UPDATE STATEMENT' | 'DELETE STATEMENT'
  | 'MERGE STATEMENT'
  | 'TABLE ACCESS' | 'EXTERNAL TABLE ACCESS' | 'INDEX' | 'INDEX UNIQUE SCAN' | 'INDEX RANGE SCAN'
  | 'INDEX FULL SCAN' | 'INDEX FAST FULL SCAN' | 'INDEX SKIP SCAN'
  | 'BUFFER' | 'NESTED LOOPS' | 'HASH JOIN' | 'MERGE JOIN' | 'CARTESIAN'
  | 'SORT ORDER BY' | 'SORT AGGREGATE' | 'SORT GROUP BY' | 'SORT UNIQUE'
  | 'HASH GROUP BY' | 'HASH UNIQUE' | 'WINDOW SORT' | 'WINDOW BUFFER'
  | 'FILTER' | 'INLIST ITERATOR' | 'COUNT' | 'VIEW' | 'CONCATENATION' | 'UNION-ALL' | 'INTERSECTION' | 'MINUS'
  | 'CONNECT BY' | 'COLLECTION ITERATOR' | 'FAST DUAL'
  | 'LOAD TABLE CONVENTIONAL' | 'UPDATE' | 'DELETE'
  | 'CREATE TABLE STATEMENT' | 'LOAD AS SELECT' | 'OPTIMIZER STATISTICS GATHERING'
  | 'CREATE INDEX STATEMENT' | 'SORT CREATE INDEX';

/** Sub-classifier added to the OPERATION column by Oracle (TABLE
 *  ACCESS FULL, INDEX RANGE SCAN, etc.). */
export type AccessPath =
  | 'FULL' | 'BY INDEX ROWID' | 'BY USER ROWID' | 'BY ROWID RANGE'
  | 'CLUSTER' | 'BY GLOBAL INDEX ROWID' | 'BY LOCAL INDEX ROWID' | '';

export class PlanNode {
  constructor(
    readonly id: number,
    readonly parentId: number | null,
    readonly position: number,
    readonly depth: number,
    readonly operation: PlanOperation,
    readonly options: string,
    readonly objectOwner: string | null,
    readonly objectName: string | null,
    readonly objectType: string | null,
    readonly cost: number,
    readonly cardinality: number,
    readonly bytes: number,
    readonly cpuCost: number,
    readonly ioCost: number,
    readonly accessPredicates: string | null,
    readonly filterPredicates: string | null,
    readonly projection: string | null,
  ) {}

  /** DBA scripts that JOIN V$SQL_PLAN with V$SQL filter on object_alias.
   *  Real Oracle synthesises it from the table alias. */
  get objectAlias(): string | null {
    return this.objectName ? `${this.objectName}@SEL$1` : null;
  }
}

const UNESTIMATED: ReadonlySet<PlanOperation> = new Set(['UPDATE', 'DELETE', 'LOAD TABLE CONVENTIONAL', 'LOAD AS SELECT', 'COUNT', 'FILTER', 'INLIST ITERATOR', 'UNION-ALL', 'INTERSECTION', 'MINUS']);
const UNCOSTED: ReadonlySet<PlanOperation> = new Set(['SORT AGGREGATE', 'SORT CREATE INDEX']);

export function hasNoEstimate(node: PlanNode): boolean {
  return UNESTIMATED.has(node.operation) || node.options.startsWith('BUILD ');
}

export function hasNoCost(node: PlanNode): boolean {
  return hasNoEstimate(node) || UNCOSTED.has(node.operation);
}

const OPTION_IN_NAME = /^(?:SORT|WINDOW) |^HASH (?:GROUP BY|UNIQUE)$/;

export function operationOf(node: PlanNode): string {
  if (node.options === 'CARTESIAN') return `${node.operation} CARTESIAN`;
  return node.options === '' && OPTION_IN_NAME.test(node.operation) ? node.operation : `${node.operation} ${node.options}`;
}

export function operationColumnsOf(node: PlanNode): readonly [operation: string, options: string] {
  if (node.options !== '' || !OPTION_IN_NAME.test(node.operation)) return [node.operation, node.options];
  const [name, ...option] = node.operation.split(' ');
  return [name, option.join(' ')];
}

export function operationNamed(operation: string, options: string): { operation: string; options: string } {
  const joined = `${operation} ${options}`;
  return OPTION_IN_NAME.test(joined) ? { operation: joined, options: '' } : { operation, options };
}

export function insertsOnlyValues(nodes: readonly PlanNode[]): boolean {
  return nodes.length === 2 && nodes[1].operation === 'LOAD TABLE CONVENTIONAL';
}

function planHash(nodes: readonly PlanNode[]): number {
  if (insertsOnlyValues(nodes)) return 0;
  let hash = 2166136261;
  const text = nodes.map(n => `${n.id}|${n.depth}|${operationOf(n)}|${n.objectName ?? ''}`).join(';');
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash >>> 0;
}

export class ExecutionPlan {
  /** Stable hash that V$SQL_PLAN populates as `PLAN_HASH_VALUE`. */
  readonly planHashValue: number;
  /** SQL_ID that produced this plan. */
  readonly sqlId: string;
  /** SQL text — repeated on the SELECT STATEMENT row by DBMS_XPLAN. */
  readonly sqlText: string;
  readonly nodes: PlanNode[];
  readonly createdAt: Date;
  readonly adaptive: boolean;

  constructor(init: {
    sqlId: string; sqlText: string; nodes: PlanNode[];
    planHashValue?: number; createdAt?: Date; adaptive?: boolean;
  }) {
    this.sqlId = init.sqlId;
    this.sqlText = init.sqlText;
    this.nodes = init.nodes;
    this.planHashValue = init.planHashValue ?? planHash(init.nodes);
    this.createdAt = init.createdAt ?? hostNowDate();
    this.adaptive = init.adaptive ?? false;
  }

  /** Total cost — sum of node costs, like Oracle's SELECT STATEMENT COST. */
  get totalCost(): number {
    return this.nodes.reduce((sum, n) => sum + n.cost, 0);
  }

  /** Combined cardinality estimate — root node value. */
  get totalRows(): number {
    return this.nodes[0]?.cardinality ?? 0;
  }
}

const COMPOUND_CONDITION = / (?:AND|OR) /;

export function cursorFilter(text: string | null): string | null {
  if (text === null) return null;
  let topLevel = text.replace(/'(?:[^']|'')*'|"[^"]*"/g, '?');
  for (let before = ''; before !== topLevel;) {
    before = topLevel;
    topLevel = topLevel.replace(/\([^()]*\)/g, '?');
  }
  return COMPOUND_CONDITION.test(topLevel) ? `(${text})` : text;
}
