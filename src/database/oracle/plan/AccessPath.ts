import type { Expression } from '../../engine/parser/ASTNode';
import { indexedKeyText, operandText } from './PredicateText';
import { columnReference, comparisonsOf, conjunctionSelectivity, rangeBounds, type ColumnLookup } from './Selectivity';
import type { IndexEstimate, OptimizerStatistics, TableEstimate } from './OptimizerStatistics';

const MULTIBLOCK_READ_COUNT = 8;
const MULTIBLOCK_TO_SINGLE_READ = 26 / 12;
const CPU_UNITS_PER_READ = 36_000_000;
const CPU_PER_BLOCK = 7121;
const CPU_PER_ROW = 130;
const CPU_PER_COLUMN = 20;
const CPU_PER_PREDICATE = 50;
const UNMEASURED_EXPRESSION_KEYS = 0.004;

const GUESSED_UNIQUE_LOOKUP = 1;

export interface Cost {
  readonly io: number;
  readonly cpu: number;
}

export const FREE: Cost = { io: 0, cpu: 0 };
export const totalCost = ({ io, cpu }: Cost): number => io + cpu / CPU_UNITS_PER_READ;
export const addCosts = (...costs: readonly Cost[]): Cost => costs.reduce((sum, cost) => ({ io: sum.io + cost.io, cpu: sum.cpu + cost.cpu }), FREE);
export const repeatCost = ({ io, cpu }: Cost, times: number): Cost => ({ io: io * times, cpu: cpu * times });
export const cpuCost = (reads: number): Cost => ({ io: 0, cpu: reads * CPU_UNITS_PER_READ });

export type AccessKind = 'FULL' | 'UNIQUE' | 'RANGE' | 'FAST FULL' | 'WHOLE';

export interface AccessPath {
  readonly kind: AccessKind;
  readonly index: IndexEstimate | null;
  readonly covering: boolean;
  readonly access: readonly Expression[];
  readonly filter: readonly Expression[];
  readonly rows: number;
  readonly indexRows: number;
  readonly cost: Cost;
  readonly indexCost: Cost;
}

export interface JoinProbe {
  readonly column: string;
  readonly predicate: Expression;
}

export interface AccessRequest {
  readonly schema: string;
  readonly table: string;
  readonly conjuncts: readonly Expression[];
  readonly probes?: readonly JoinProbe[];
  readonly neededColumns: ReadonlySet<string> | null;
  readonly tableColumns: readonly string[];
  readonly indexUse?: 'LOCATE' | 'NONE';
}

export function scanCost(blocks: number, rows: number, columns: number, predicates: number): Cost {
  return {
    io: 1 + Math.ceil(((blocks + 1) * MULTIBLOCK_TO_SINGLE_READ) / MULTIBLOCK_READ_COUNT),
    cpu: blocks * CPU_PER_BLOCK + rows * (CPU_PER_ROW + CPU_PER_COLUMN * columns + CPU_PER_PREDICATE * predicates),
  };
}

export const estimatedRows = (rows: number): number => Math.max(1, Math.round(rows));

interface IndexMatch {
  readonly access: readonly Expression[];
  readonly probed: readonly string[];
  readonly fullKey: boolean;
}

function equalityKeys(part: Expression): readonly (string | null)[] {
  if (part.type === 'InExpr' && !part.negated && Array.isArray(part.values)) return part.values.length === 1 ? [keyOf(part.expr)] : [];
  return comparisonsOf(part).filter(({ operator, value }) => operator === '=' && columnReference(value) === null).map(({ subject }) => keyOf(subject));
}

function filteredColumns(part: Expression): readonly string[] {
  if (part.type === 'InExpr') return [columnReference(part.expr)?.column].filter(column => column !== undefined);
  const compared = comparisonsOf(part).filter(({ value }) => columnReference(value) === null).map(({ subject }) => columnReference(subject)?.column);
  return [...compared, ...rangeBounds(part).map(({ column }) => column.column)].filter(column => column !== undefined);
}

function keyOf(expr: Expression): string | null {
  const column = columnReference(expr);
  if (column !== null) return column.column;
  const text = expr.type === 'FunctionCall' || expr.type === 'BinaryExpr' ? operandText(expr) : null;
  return text === null ? null : indexedKeyText(text);
}

function matchIndex(index: IndexEstimate, conjuncts: readonly Expression[], probes: readonly JoinProbe[]): IndexMatch | null {
  const access: Expression[] = [];
  const probed: string[] = [];
  let equal = 0;
  for (const column of index.columns) {
    const probe = probes.find(candidate => candidate.column === column);
    const equality = conjuncts.find(part => equalityKeys(part).includes(column));
    if (probe !== undefined || equality !== undefined) {
      equal++;
      if (probe !== undefined) { access.push(probe.predicate); probed.push(column); }
      if (equality !== undefined) access.push(equality);
      continue;
    }
    const bounds = conjuncts.filter(part => rangeBounds(part).some(bound => bound.column.column === column));
    access.push(...bounds);
    break;
  }
  return access.length === 0 ? null : { access, probed, fullKey: equal === index.columns.length };
}

export class AccessPathChooser {
  constructor(private readonly statistics: OptimizerStatistics) {}

  choose(request: AccessRequest): AccessPath {
    const lookup: ColumnLookup = ({ column }) => this.statistics.column(request.schema, request.table, column);
    const table = this.statistics.table(request.schema, request.table);
    for (const column of request.conjuncts.flatMap(filteredColumns)) this.statistics.noteUse(request.schema, request.table, column);
    const probes = request.probes ?? [];
    const probeShare = probes.reduce((share, { column }) => share / (lookup({ table: null, column })?.distinct ?? table.rows), 1);
    const share = conjunctionSelectivity(request.conjuncts, lookup) * probeShare;
    const indexes = this.statistics.usableIndexes(request.schema, request.table);
    const matched = indexes.map(index => ({ index, match: matchIndex(index, request.conjuncts, probes) }));
    const exact = matched.find(({ index, match }) => index.columns.length > 1 && match?.fullKey === true && match.access.length === request.conjuncts.length + probes.length);
    const measured = exact ?? matched.find(({ index, match }) => index.expressionsMeasured && match?.fullKey === true && request.conjuncts.length === 1 && !this.isColumn(request, index.columns[0]));
    const rows = estimatedRows(measured === undefined ? table.rows * share : table.rows / measured.index.distinctKeys);
    const candidates = [this.fullScan(request, table, rows)];
    if (request.indexUse !== 'NONE') for (const index of indexes) candidates.push(...this.throughIndex(request, table, index, rows, lookup));
    return candidates.reduce((best, candidate) => (this.preferred(candidate, best) ? candidate : best));
  }

  private preferred(candidate: AccessPath, best: AccessPath): boolean {
    const [mine, other] = [totalCost(candidate.cost), totalCost(best.cost)];
    if (candidate.kind === 'UNIQUE' && best.kind !== 'UNIQUE') return Math.round(mine) <= Math.round(other);
    return Math.round(mine) === Math.round(other) ? best.kind === 'FULL' || mine < other : mine < other;
  }

  private isColumn({ schema, table }: AccessRequest, key: string): boolean {
    return this.statistics.column(schema, table, key) !== null;
  }

  private fullScan(request: AccessRequest, table: TableEstimate, rows: number): AccessPath {
    const cost = scanCost(table.blocks, table.rows, request.neededColumns?.size ?? 0, request.conjuncts.length);
    return {
      kind: 'FULL', index: null, covering: false, access: [], rows, indexRows: 0, cost, indexCost: FREE,
      filter: [...request.conjuncts, ...(request.probes ?? []).map(({ predicate }) => predicate)],
    };
  }

  private throughIndex(request: AccessRequest, table: TableEstimate, index: IndexEstimate, rows: number, lookup: ColumnLookup): AccessPath[] {
    const everything = [...request.conjuncts, ...(request.probes ?? []).map(({ predicate }) => predicate)];
    const read = request.neededColumns ?? new Set(request.tableColumns);
    const covering = request.indexUse === undefined && (request.neededColumns !== null || read.size > 0) && [...read].every(column => index.columns.includes(column));
    const match = matchIndex(index, request.conjuncts, request.probes ?? []);
    if (match === null) {
      if (!covering || !index.columns.some(column => lookup({ table: null, column })?.nullFraction === 0 && this.statistics.isMandatory(request.schema, request.table, column))) return [];
      const cost = scanCost(index.leafBlocks, table.rows, request.neededColumns?.size ?? 0, everything.length);
      const whole = index.levels === 0;
      return [{ kind: whole ? 'WHOLE' : 'FAST FULL', index, covering, access: [], filter: everything, rows, indexRows: rows, cost: whole ? { ...cost, io: 1 } : cost, indexCost: cost }];
    }
    const filter = everything.filter(part => !match.access.includes(part));
    if (index.unique && match.fullKey) {
      const guessed = !index.gathered && match.probed.length === 0;
      const indexCost = { io: guessed ? GUESSED_UNIQUE_LOOKUP : index.levels, cpu: CPU_PER_BLOCK };
      return [{ kind: 'UNIQUE', index, covering, access: match.access, filter, rows: 1, indexRows: 1, indexCost, cost: covering || guessed ? indexCost : addCosts(indexCost, { io: 1, cpu: CPU_PER_BLOCK }) }];
    }
    const known = match.access.filter(part => request.conjuncts.includes(part));
    const onExpression = !this.isColumn(request, index.columns[0]);
    const share = onExpression && !index.expressionsMeasured ? UNMEASURED_EXPRESSION_KEYS
      : match.fullKey && (onExpression || index.columns.length > 1) ? 1 / index.distinctKeys
        : conjunctionSelectivity(known, lookup) * match.probed.reduce((product, column) => product / (lookup({ table: null, column })?.distinct ?? table.rows), 1);
    const leaves = Math.max(1, Math.ceil(index.leafBlocks * share));
    const indexCost = { io: match.fullKey && index.levels === 1 ? leaves : index.levels + leaves, cpu: CPU_PER_BLOCK * leaves };
    const reads = Math.max(1, Math.ceil(index.clustering * share));
    return [{
      kind: 'RANGE', index, covering, access: match.access, filter, rows, indexRows: estimatedRows(table.rows * share), indexCost,
      cost: covering ? indexCost : addCosts(indexCost, { io: reads, cpu: reads * CPU_PER_BLOCK }),
    }];
  }
}
