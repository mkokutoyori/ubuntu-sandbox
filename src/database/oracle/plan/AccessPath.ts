import type { Expression } from '../../engine/parser/ASTNode';
import { disjunctsOf, indexedKeyText, operandText } from './PredicateText';
import { ConditionCost } from './ConditionCost';
import { columnReference, comparisonsOf, conjunctionSelectivity, rangeBounds, type ColumnLookup } from './Selectivity';
import { mentionedColumns } from './StatementColumns';
import type { IndexEstimate, OptimizerStatistics, TableEstimate } from './OptimizerStatistics';

const MULTIBLOCK_READ_COUNT = 8;
const MULTIBLOCK_TO_SINGLE_READ = 26 / 12;
const CPU_UNITS_PER_READ = 36_000_000;
const CPU_PER_BLOCK = 7121.44;
const CPU_PER_INDEX_ROW = 120;
const CPU_PER_RANGE_ROW = 200;
const CPU_PER_SINGLE_LEAF_LOOKUP = 1050;
const CPU_PER_ROW = 130;
const CPU_PER_COLUMN = 20;
const UNMEASURED_EXPRESSION_KEYS = 0.004;

const GUESSED_UNIQUE_LOOKUP = 1;
const ROUNDING_NOISE = 1e-6;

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
  readonly iterated?: boolean;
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
  readonly indexUse?: 'LOCATE' | 'DELETE' | 'NONE';
}

const CPU_PER_SORTED_COMPARISON = 45.055;

export function sortCost(rows: number): Cost {
  return { io: 0, cpu: CPU_UNITS_PER_READ + CPU_PER_SORTED_COMPARISON * rows * Math.log2(rows) };
}

const HEADER_SHARE = 0.5;

export function scanCost(blocks: number, rows: number, cpuPerRow: number): Cost {
  return {
    io: 1 + Math.ceil(((blocks + HEADER_SHARE) * MULTIBLOCK_TO_SINGLE_READ) / MULTIBLOCK_READ_COUNT),
    cpu: blocks * CPU_PER_BLOCK + rows * cpuPerRow,
  };
}

const BLOCKS_READ_AGAIN = MULTIBLOCK_TO_SINGLE_READ / MULTIBLOCK_READ_COUNT;

export function rescanCosts(blocks: number, times: number, cpu: number): { readonly once: Cost; readonly all: Cost } {
  return { once: { io: blocks * BLOCKS_READ_AGAIN, cpu }, all: { io: 1 + Math.ceil(blocks * BLOCKS_READ_AGAIN * times), cpu: cpu * times } };
}

const SPREAD_OF_LOOKUPS = 0.73;
const LEAVES_READ_TOGETHER = 5;

function leavesOfLookups(leafBlocks: number, touched: number): number {
  const spread = leafBlocks * SPREAD_OF_LOOKUPS - LEAVES_READ_TOGETHER;
  if (spread <= 1) return 1;
  return Math.max(1, spread * (1 - (LEAVES_READ_TOGETHER + 1) / leafBlocks) * Math.log(1 + touched / spread));
}

export const estimatedRows = (rows: number): number => Math.max(1, Math.round(rows));

interface IndexMatch {
  readonly access: readonly Expression[];
  readonly probed: readonly string[];
  readonly fullKey: boolean;
  readonly lookups: number;
}

function equalityKeys(part: Expression): readonly (string | null)[] {
  if (part.type === 'InExpr' && !part.negated && Array.isArray(part.values)) return part.values.length === 1 ? [keyOf(part.expr)] : [];
  return comparisonsOf(part).filter(({ operator, value }) => operator === '=' && columnReference(value) === null).map(({ subject }) => keyOf(subject));
}

function listedKey(part: Expression): { readonly key: string; readonly values: number } | null {
  if (part.type === 'ParenExpr') return listedKey(part.expr);
  if (part.type === 'InExpr') {
    const key = keyOf(part.expr);
    return part.negated || !Array.isArray(part.values) || part.values.some(value => columnReference(value) !== null) || key === null ? null : { key, values: part.values.length };
  }
  const alternatives = disjunctsOf(part);
  if (alternatives.length < 2) return null;
  const [first, ...others] = alternatives.map(equalityKeys);
  const key = first.find(candidate => candidate !== null && others.every(keys => keys.includes(candidate))) ?? null;
  return key === null ? null : { key, values: alternatives.length };
}

function filteredColumns(part: Expression): readonly string[] {
  if (part.type === 'InExpr') return [columnReference(part.expr)?.column].filter(column => column !== undefined);
  const compared = comparisonsOf(part).filter(({ value }) => columnReference(value) === null).map(({ subject }) => columnReference(subject)?.column);
  return [...compared, ...rangeBounds(part).map(({ column }) => column.column)].filter(column => column !== undefined);
}

function columnsIn(conjuncts: readonly Expression[]): ReadonlySet<string> {
  const { byName, byTable } = mentionedColumns(conjuncts);
  return new Set([...byName, ...[...byTable.values()].flatMap(columns => [...columns])]);
}

function refusesNullIn(part: Expression, column: string): boolean {
  if (part.type === 'ParenExpr') return refusesNullIn(part.expr, column);
  if (part.type === 'IsNullExpr') return part.negated === true && columnReference(part.expr)?.column === column;
  return filteredColumns(part).includes(column);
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
  let lookups = 1;
  for (const column of index.columns) {
    const probe = probes.find(candidate => candidate.column === column);
    const equality = conjuncts.find(part => equalityKeys(part).includes(column));
    if (probe !== undefined || equality !== undefined) {
      equal++;
      if (probe !== undefined) { access.push(probe.predicate); probed.push(column); }
      if (equality !== undefined) access.push(equality);
      continue;
    }
    const listed = probes.length > 0 ? undefined : conjuncts.find(part => listedKey(part)?.key === column);
    if (listed !== undefined) {
      equal++;
      lookups *= listedKey(listed)!.values;
      access.push(listed);
      continue;
    }
    const bounds = conjuncts.filter(part => rangeBounds(part).some(bound => bound.column.column === column));
    access.push(...bounds);
    break;
  }
  return access.length === 0 ? null : { access, probed, fullKey: equal === index.columns.length, lookups };
}

export class AccessPathChooser {
  private recorded: AccessRequest[] | null = null;

  constructor(private readonly statistics: OptimizerStatistics) {}

  requestsMadeBy(run: () => void): readonly AccessRequest[] {
    const requests: AccessRequest[] = [];
    this.recorded = requests;
    try {
      run();
    } finally {
      this.recorded = null;
    }
    return requests;
  }

  choose(request: AccessRequest): AccessPath {
    this.recorded?.push(request);
    const lookup: ColumnLookup = ({ column }) => this.statistics.column(request.schema, request.table, column);
    const table = this.statistics.table(request.schema, request.table);
    const conditions = new ConditionCost(lookup, column => this.statistics.typeOf(request.schema, request.table, column));
    for (const column of request.conjuncts.flatMap(filteredColumns)) this.statistics.noteUse(request.schema, request.table, column);
    const probes = request.probes ?? [];
    const probeShare = probes.reduce((share, { column }) => share / (lookup({ table: null, column })?.distinct ?? table.rows), 1);
    const share = conjunctionSelectivity(request.conjuncts, lookup) * probeShare;
    const readsNoIndex = request.indexUse === 'NONE' && request.conjuncts.length === 0 && probes.length === 0;
    const indexes = readsNoIndex ? [] : this.statistics.usableIndexes(request.schema, request.table);
    const matched = indexes.map(index => ({ index, match: matchIndex(index, request.conjuncts, probes) }));
    const exact = matched.find(({ index, match }) => index.columns.length > 1 && match?.fullKey === true && match.access.length === request.conjuncts.length + probes.length);
    const measured = exact ?? matched.find(({ index, match }) => index.expressionsMeasured && match?.fullKey === true && request.conjuncts.length === 1 && !this.isColumn(request, index.columns[0]));
    const rows = estimatedRows(measured === undefined ? table.rows * share : table.rows * (measured.match?.lookups ?? 1) / measured.index.distinctKeys);
    const candidates = [this.fullScan(request, table, rows, conditions)];
    if (request.indexUse !== 'NONE') for (const index of indexes) candidates.push(...this.throughIndex(request, table, index, rows, lookup, conditions));
    return candidates.reduce((best, candidate) => (this.preferred(candidate, best) ? candidate : best));
  }

  private preferred(candidate: AccessPath, best: AccessPath): boolean {
    const [mine, other] = [totalCost(candidate.cost), totalCost(best.cost)];
    if (candidate.kind === 'UNIQUE' && candidate.iterated !== true && best.kind !== 'UNIQUE') return Math.round(mine) <= Math.round(other);
    return Math.round(mine) === Math.round(other) ? best.kind === 'FULL' || mine < other : mine < other;
  }

  private isColumn({ schema, table }: AccessRequest, key: string): boolean {
    return this.statistics.column(schema, table, key) !== null;
  }

  private fullScan(request: AccessRequest, table: TableEstimate, rows: number, conditions: ConditionCost): AccessPath {
    const needed = request.neededColumns ?? new Set(request.tableColumns);
    const lastOf = (columns: ReadonlySet<string>): number => request.tableColumns.reduce((last, column, at) => (columns.has(column) ? at + 1 : last), 0);
    const lastFiltered = Math.max(1, lastOf(columnsIn(request.conjuncts)));
    const lastRead = Math.max(lastFiltered, lastOf(needed));
    const ordered = conditions.inEvaluationOrder(request.conjuncts);
    return {
      kind: 'FULL', index: null, covering: false, access: [], rows, indexRows: 0, indexCost: FREE,
      cost: addCosts(scanCost(table.blocks, table.rows, CPU_PER_ROW + CPU_PER_COLUMN * lastFiltered + conditions.ofAll(ordered)), { io: 0, cpu: rows * CPU_PER_COLUMN * (lastRead - lastFiltered) }),
      filter: [...ordered, ...(request.probes ?? []).map(({ predicate }) => predicate)],
    };
  }

  private throughIndex(request: AccessRequest, table: TableEstimate, index: IndexEstimate, rows: number, lookup: ColumnLookup, conditions: ConditionCost): AccessPath[] {
    const everything = [...request.conjuncts, ...(request.probes ?? []).map(({ predicate }) => predicate)];
    const read = request.neededColumns ?? new Set(request.tableColumns);
    const covering = (request.indexUse === undefined || request.indexUse === 'LOCATE') && (request.neededColumns !== null || read.size > 0) && [...read].every(column => index.columns.includes(column));
    const match = matchIndex(index, request.conjuncts, request.probes ?? []);
    const wholly = this.wholeIndex(request, table, index, rows, covering, everything, lookup, conditions);
    if (match === null) return wholly;
    const filter = conditions.inEvaluationOrder(everything.filter(part => !match.access.includes(part)));
    if (match.lookups > 1) return [this.iteratedLookups(request, table, index, match, filter, rows, covering, lookup)];
    if (index.unique && match.fullKey) {
      const guessed = !index.gathered && match.probed.length === 0;
      const indexCost = { io: guessed ? GUESSED_UNIQUE_LOOKUP : index.levels, cpu: index.levels === 0 ? CPU_PER_SINGLE_LEAF_LOOKUP : CPU_PER_BLOCK };
      return [{ kind: 'UNIQUE', index, covering, access: match.access, filter, rows: 1, indexRows: 1, indexCost, cost: covering || guessed ? indexCost : addCosts(indexCost, { io: 1, cpu: CPU_PER_BLOCK }) }];
    }
    const known = match.access.filter(part => request.conjuncts.includes(part));
    const onExpression = !this.isColumn(request, index.columns[0]);
    const share = onExpression && !index.expressionsMeasured && index.assumed !== true ? UNMEASURED_EXPRESSION_KEYS
      : match.fullKey && (onExpression || index.columns.length > 1) ? 1 / index.distinctKeys
        : conjunctionSelectivity(known, lookup) * match.probed.reduce((product, column) => product / (lookup({ table: null, column })?.distinct ?? table.rows), 1);
    const leaves = Math.max(1, Math.ceil(index.leafBlocks * share));
    const indexRows = estimatedRows(table.rows * share);
    const indexCost = { io: match.fullKey && index.levels === 1 ? leaves : index.levels + leaves, cpu: CPU_PER_BLOCK * (index.levels + leaves) + CPU_PER_RANGE_ROW * Math.max(1, Math.ceil(table.rows * share - ROUNDING_NOISE)) };
    const reads = Math.max(1, Math.ceil(index.clustering * share));
    const ranged: AccessPath = {
      kind: 'RANGE', index, covering, access: match.access, filter, rows, indexRows, indexCost,
      cost: covering || (request.indexUse === 'DELETE' && filter.length === 0) ? indexCost : addCosts(indexCost, { io: reads, cpu: reads * CPU_PER_BLOCK }),
    };
    return [ranged, ...wholly.filter(({ kind, cost }) => kind === 'FAST FULL' && Math.round(totalCost(cost)) < Math.round(totalCost(ranged.cost)))];
  }

  private iteratedLookups(
    request: AccessRequest, table: TableEstimate, index: IndexEstimate, match: IndexMatch, filter: readonly Expression[], rows: number, covering: boolean, lookup: ColumnLookup,
  ): AccessPath {
    const wholeKey = match.fullKey && index.columns.length > 1;
    const share = wholeKey ? Math.min(1, match.lookups / index.distinctKeys) : conjunctionSelectivity(match.access, lookup);
    const leaves = leavesOfLookups(index.leafBlocks, match.lookups * Math.ceil(index.leafBlocks * share / match.lookups));
    const read = wholeKey ? Math.ceil(leaves) : Math.round(index.levels + leaves);
    const indexRows = estimatedRows(table.rows * share);
    const indexCost = { io: read, cpu: CPU_PER_BLOCK * read + CPU_PER_RANGE_ROW * indexRows };
    const reads = Math.max(1, Math.ceil(index.clustering * share));
    return {
      kind: index.unique && match.fullKey ? 'UNIQUE' : 'RANGE', index, covering, access: match.access, filter, rows, indexRows, indexCost, iterated: true,
      cost: covering || (request.indexUse === 'DELETE' && filter.length === 0) ? indexCost : addCosts(indexCost, { io: reads, cpu: reads * CPU_PER_BLOCK }),
    };
  }

  private wholeIndex(
    request: AccessRequest, table: TableEstimate, index: IndexEstimate, rows: number, covering: boolean, filter: readonly Expression[], lookup: ColumnLookup, conditions: ConditionCost,
  ): AccessPath[] {
    const holdsEveryRow = (column: string): boolean =>
      (lookup({ table: null, column })?.nullFraction === 0 && this.statistics.isMandatory(request.schema, request.table, column)) || filter.some(part => refusesNullIn(part, column));
    if (!covering || !index.columns.some(holdsEveryRow)) return [];
    const ordered = conditions.inEvaluationOrder(filter);
    const whole = index.levels === 0;
    const cost = scanCost(index.leafBlocks, table.rows, (whole ? CPU_PER_RANGE_ROW : CPU_PER_INDEX_ROW) + conditions.ofAll(ordered));
    const read = whole ? { ...cost, io: 1 } : cost;
    return [{ kind: whole ? 'WHOLE' : 'FAST FULL', index, covering, access: [], filter: ordered, rows, indexRows: rows, cost: read, indexCost: read }];
  }
}
