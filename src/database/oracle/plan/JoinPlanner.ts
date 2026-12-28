import type { Expression } from '../../engine/parser/ASTNode';
import { addCosts, repeatCost, rescanCosts, totalCost, type AccessPath, type Cost, type JoinProbe } from './AccessPath';
import { predicateText } from './PredicateText';
import type { PlanStep } from './PlanStep';
import { columnReference, comparisonsOf } from './Selectivity';
import { tablesOf } from './StatementColumns';

const REORDERED_SOURCES = 4;
const HASH_CPU = 600_000;
const HASH_CPU_PER_BUILT_ROW = 150;
const HASH_CPU_PER_PROBING_ROW = 100;

export interface JoinSource {
  readonly alias: string;
  readonly outer: boolean;
  readonly alone: PlanStep;
  readonly scannedBlocks: number | null;
  readonly path: (probes: readonly JoinProbe[]) => AccessPath | null;
  readonly step: (path: AccessPath, dependent: boolean) => PlanStep;
  readonly distinct: (column: string) => number;
}

interface Joined {
  readonly step: PlanStep;
  readonly sources: readonly JoinSource[];
  readonly remaining: readonly Expression[];
  readonly retained: readonly Expression[];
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

function bufferedAgain({ alone, scannedBlocks }: JoinSource, times: number): PlanStep {
  const sorted = (cost: Cost, child: PlanStep): PlanStep => ({ operation: 'BUFFER', options: 'SORT', rows: alone.rows, width: alone.width, cost, children: [child] });
  if (times <= 1) return sorted(alone.cost, alone);
  if (scannedBlocks === null) return sorted(repeatCost(alone.cost, times), alone);
  const { once, all } = rescanCosts(scannedBlocks, times, alone.cost.cpu);
  return sorted(all, { ...alone, cost: once, ...(alone.options === 'FULL SCAN' ? { options: 'FAST FULL SCAN' } : {}) });
}

function joinWith(left: Joined, right: JoinSource): Joined {
  const present = new Set([...left.sources.map(({ alias }) => alias), right.alias]);
  const within = (part: Expression): boolean => [...tablesOf(part)].every(alias => present.has(alias));
  const applicable = left.remaining.filter(within);
  const retained = left.retained.filter(within);
  const implied = retained.map(part => equalityJoin(part, left.sources, right)).filter(found => found !== null);
  const remaining = left.remaining.filter(part => !applicable.includes(part));
  const equalities = applicable.map(part => equalityJoin(part, left.sources, right)).filter(found => found !== null);
  const residual = applicable.filter(part => !equalities.some(({ predicate }) => predicate === part));
  const width = left.step.width + right.alone.width;
  const matched = equalities.reduce((share, { distinct }) => share / distinct, 1) * 0.05 ** residual.length;
  const rows = Math.max(right.outer ? left.step.rows : 1, Math.round(left.step.rows * right.alone.rows * matched));
  const settled = (step: PlanStep, adaptive: boolean): Joined => ({ step, sources: [...left.sources, right], remaining, retained: left.retained.filter(part => !retained.includes(part)), adaptive: left.adaptive || adaptive });
  const suffix = right.outer ? 'OUTER' : '';

  if (applicable.length === 0 && implied.length === 0 && !right.outer && (left.step.rows > 1 || left.step.options === 'FULL')) {
    const buffered = bufferedAgain(right, left.step.rows);
    return settled({ operation: 'MERGE JOIN', options: 'CARTESIAN', rows, width, cost: addCosts(left.step.cost, buffered.cost), children: [left.step, buffered] }, false);
  }
  const candidates: Joined[] = [];
  if (equalities.length + implied.length > 0) {
    const swapped = right.alone.rows * right.alone.width < left.step.rows * left.step.width;
    const [built, probing] = swapped ? [right.alone.rows, left.step.rows] : [left.step.rows, right.alone.rows];
    const cpu: Cost = { io: 0, cpu: HASH_CPU + HASH_CPU_PER_BUILT_ROW * built + HASH_CPU_PER_PROBING_ROW * probing };
    candidates.push(settled({
      operation: 'HASH JOIN', options: right.outer && swapped ? 'RIGHT OUTER' : suffix, rows, width, cost: addCosts(left.step.cost, right.alone.cost, cpu),
      access: predicateText([...equalities, ...implied].map(({ predicate }) => predicate)), filter: predicateText(residual),
      children: swapped ? [right.alone, left.step] : [left.step, right.alone],
    }, false));
  }
  const [hashed] = candidates;
  const loops = nestedLoops(left, right, equalities, residual, { rows, width, suffix, settled });
  const rereads = loops.step.children?.[1]?.options === 'FULL';
  if (hashed === undefined || !rereads || Math.round(totalCost(loops.step.cost)) < Math.round(totalCost(hashed.step.cost))) candidates.push(loops);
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

export function planJoin(sources: readonly JoinSource[], predicates: readonly Expression[], retained: readonly Expression[] = []): PlannedJoin {
  const starting = (source: JoinSource): Joined => ({ step: source.alone, sources: [source], remaining: predicates, retained, adaptive: false });
  const fixed = sources.length > REORDERED_SOURCES || sources.some(({ outer }) => outer);
  const byRows = [...sources].sort((left, right) => left.alone.rows - right.alone.rows);
  const orders = fixed ? [[...sources]] : permutations(byRows);
  const plans = orders.map(([first, ...rest]) => rest.reduce(joinWith, starting(first)));
  const best = cheapest(plans);
  return { step: best.step, adaptive: best.adaptive };
}
