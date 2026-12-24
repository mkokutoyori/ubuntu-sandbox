import type { Expression } from '../../engine/parser/ASTNode';
import { addCosts, repeatCost, totalCost, type AccessPath, type Cost, type JoinProbe } from './AccessPath';
import { predicateText } from './PredicateText';
import type { PlanStep } from './PlanStep';
import { columnReference, comparisonsOf } from './Selectivity';
import { tablesOf } from './StatementColumns';

const REORDERED_SOURCES = 4;
const HASH_CPU_PER_ROW = 150;

export interface JoinSource {
  readonly alias: string;
  readonly outer: boolean;
  readonly alone: PlanStep;
  readonly path: (probes: readonly JoinProbe[]) => AccessPath | null;
  readonly step: (path: AccessPath, dependent: boolean) => PlanStep;
  readonly distinct: (column: string) => number;
}

interface Joined {
  readonly step: PlanStep;
  readonly sources: readonly JoinSource[];
  readonly remaining: readonly Expression[];
  readonly adaptive: boolean;
}

interface EqualityJoin {
  readonly predicate: Expression;
  readonly inner: string;
  readonly distinct: number;
}

export interface PlannedJoin {
  readonly step: PlanStep;
  readonly adaptive: boolean;
}

function permutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [[...items]];
  return items.flatMap((item, at) => permutations([...items.slice(0, at), ...items.slice(at + 1)]).map(rest => [item, ...rest]));
}

function equalityJoin(predicate: Expression, left: readonly JoinSource[], right: JoinSource): EqualityJoin | null {
  for (const { subject, operator, value } of comparisonsOf(predicate)) {
    const [inner, outer] = [columnReference(subject), columnReference(value)];
    const source = left.find(candidate => candidate.alias === outer?.table);
    if (operator !== '=' || inner?.table !== right.alias || outer === null || source === undefined) continue;
    return { predicate, inner: inner.column, distinct: Math.max(right.distinct(inner.column), source.distinct(outer.column)) };
  }
  return null;
}

function cheapest(candidates: readonly Joined[]): Joined {
  return candidates.reduce((best, candidate) => (totalCost(candidate.step.cost) < totalCost(best.step.cost) ? candidate : best));
}

function joinWith(left: Joined, right: JoinSource): Joined {
  const present = new Set([...left.sources.map(({ alias }) => alias), right.alias]);
  const applicable = left.remaining.filter(part => [...tablesOf(part)].every(alias => present.has(alias)));
  const remaining = left.remaining.filter(part => !applicable.includes(part));
  const equalities = applicable.map(part => equalityJoin(part, left.sources, right)).filter(found => found !== null);
  const residual = applicable.filter(part => !equalities.some(({ predicate }) => predicate === part));
  const width = left.step.width + right.alone.width;
  const matched = equalities.reduce((share, { distinct }) => share / distinct, 1) * 0.05 ** residual.length;
  const rows = Math.max(right.outer ? left.step.rows : 1, Math.round(left.step.rows * right.alone.rows * matched));
  const settled = (step: PlanStep, adaptive: boolean): Joined => ({ step, sources: [...left.sources, right], remaining, adaptive: left.adaptive || adaptive });
  const suffix = right.outer ? 'OUTER' : '';

  if (applicable.length === 0 && left.step.rows > 1 && !right.outer) {
    const cost = addCosts(left.step.cost, repeatCost(right.alone.cost, left.step.rows));
    const buffered: PlanStep = { operation: 'BUFFER', options: 'SORT', rows: right.alone.rows, width: right.alone.width, cost: repeatCost(right.alone.cost, left.step.rows), children: [right.alone] };
    return settled({ operation: 'MERGE JOIN', options: 'CARTESIAN', rows, width, cost, children: [left.step, buffered] }, false);
  }
  const candidates: Joined[] = [];
  if (equalities.length > 0) {
    const swapped = right.alone.rows * right.alone.width < left.step.rows * left.step.width;
    const cpu: Cost = { io: 0, cpu: HASH_CPU_PER_ROW * (left.step.rows + right.alone.rows) };
    candidates.push(settled({
      operation: 'HASH JOIN', options: right.outer && swapped ? 'RIGHT OUTER' : suffix, rows, width, cost: addCosts(left.step.cost, right.alone.cost, cpu),
      access: predicateText(equalities.map(({ predicate }) => predicate)), filter: predicateText(residual),
      children: swapped ? [right.alone, left.step] : [left.step, right.alone],
    }, false));
  }
  candidates.push(nestedLoops(left, right, equalities, residual, { rows, width, suffix, settled }));
  return cheapest(candidates);
}

interface LoopShape {
  readonly rows: number;
  readonly width: number;
  readonly suffix: string;
  readonly settled: (step: PlanStep, adaptive: boolean) => Joined;
}

function nestedLoops(left: Joined, right: JoinSource, equalities: readonly EqualityJoin[], residual: readonly Expression[], { rows, width, suffix, settled }: LoopShape): Joined {
  const path = right.path([...equalities.map(({ inner, predicate }) => ({ column: inner, predicate })), ...residual.map(predicate => ({ column: '', predicate }))]);
  const inner = path === null ? right.alone : right.step(path, true);
  const cost = addCosts(left.step.cost, repeatCost(inner.cost, left.step.rows));
  const loop = (children: readonly PlanStep[]): PlanStep => ({ operation: 'NESTED LOOPS', options: suffix, rows, width, cost, children });
  const probed = path !== null && path.kind !== 'FULL' && equalities.some(({ predicate }) => path.access.includes(predicate));
  const [index] = inner.children ?? [];
  if (!probed || index === undefined || suffix !== '') return settled(loop([left.step, inner]), false);
  return settled(loop([loop([left.step, index]), { ...inner, options: 'BY INDEX ROWID', children: [] }]), true);
}

export function planJoin(sources: readonly JoinSource[], predicates: readonly Expression[]): PlannedJoin {
  const starting = (source: JoinSource): Joined => ({ step: source.alone, sources: [source], remaining: predicates, adaptive: false });
  const fixed = sources.length > REORDERED_SOURCES || sources.some(({ outer }) => outer);
  const byRows = [...sources].sort((left, right) => left.alone.rows - right.alone.rows);
  const orders = fixed ? [[...sources]] : permutations(byRows);
  const plans = orders.map(([first, ...rest]) => rest.reduce(joinWith, starting(first)));
  const best = cheapest(plans);
  return { step: best.step, adaptive: best.adaptive };
}
