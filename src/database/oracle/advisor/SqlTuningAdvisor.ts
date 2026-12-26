import type { Statement } from '../../engine/parser/ASTNode';
import { candidateKeys, columnUseOf, keyText, type IndexKey } from './IndexCandidate';
import type { ExecutionPlan } from '../plan/ExecutionPlan';
import type { PlanGenerator } from '../plan/PlanGenerator';
import { totalCost, type AccessRequest } from '../plan/AccessPath';
import type { IndexEstimate } from '../plan/OptimizerStatistics';

const SUFFICIENT_GAIN = 0.5;
const MOST_MODIFIED = 0.5;
const DICTIONARY_OWNER = 'SYS';

export interface RecommendedIndex {
  readonly owner: string;
  readonly name: string;
  readonly table: string;
  readonly key: string;
}

export type TuningFinding =
  | { readonly kind: 'STATISTICS'; readonly owner: string; readonly table: string; readonly indexed: boolean; readonly stale: boolean }
  | { readonly kind: 'INDEX'; readonly indexes: readonly RecommendedIndex[]; readonly benefit: number }
  | { readonly kind: 'UNION' | 'CARTESIAN PRODUCT'; readonly line: number };

export interface TuningOutcome {
  readonly error: string | null;
  readonly supported: boolean;
  readonly missingBinds: boolean;
  readonly findings: readonly TuningFinding[];
  readonly original: ExecutionPlan | null;
  readonly withIndexes: ExecutionPlan | null;
}

export interface TunedStatement {
  readonly statement: Statement;
  readonly schema: string;
  readonly taskId: number;
  readonly bindsKnown: boolean;
}

interface Candidate {
  readonly schema: string;
  readonly table: string;
  readonly key: IndexKey;
  readonly index: IndexEstimate;
}

interface Recommendation {
  readonly finding: TuningFinding;
  readonly plan: ExecutionPlan;
}

const nothingFound: TuningOutcome = { error: null, supported: true, missingBinds: false, findings: [], original: null, withIndexes: null };
export const refusedStatement = (error: string): TuningOutcome => ({ ...nothingFound, error });

function isSupported(statement: Statement): boolean {
  if (statement.type === 'InsertStatement') return statement.query !== undefined;
  if (statement.type === 'CreateTableStatement') return statement.asSelect !== undefined;
  return ['SelectStatement', 'UpdateStatement', 'DeleteStatement', 'MergeStatement'].includes(statement.type);
}

const statementCost = ({ nodes: [{ ioCost, cpuCost }] }: ExecutionPlan): number => totalCost({ io: ioCost, cpu: cpuCost });
const publishedCost = (plan: ExecutionPlan): number => Math.max(1, plan.nodes[0].cost);
const indexName = (taskId: number, rank: number): string => `IDX$$_${taskId.toString(16).toUpperCase().padStart(4, '0')}${String(rank).padStart(4, '0')}`;

export class SqlTuningAdvisor {
  constructor(private readonly planner: PlanGenerator) {}

  tune({ statement, schema, taskId, bindsKnown }: TunedStatement): TuningOutcome {
    if (!isSupported(statement)) return { ...nothingFound, supported: false };
    const original = this.planner.generate(statement, '', '', schema);
    const requests = this.planner.accessRequests(statement, schema).filter(({ schema: owner, table }) => owner !== DICTIONARY_OWNER && this.planner.statistics.holds(owner, table));
    const recommended = this.recommendedIndexes(statement, schema, requests, original, taskId);
    return {
      ...nothingFound, original, withIndexes: recommended?.plan ?? null,
      missingBinds: !bindsKnown && JSON.stringify(statement).includes('"type":"BindVariable"'),
      findings: [...this.statisticsFindings(requests), ...(recommended === null ? [] : [recommended.finding]), ...restructurings(original)],
    };
  }

  private statisticsFindings(requests: readonly AccessRequest[]): TuningFinding[] {
    const tables = new Map(requests.map(({ schema, table }) => [`${schema}.${table}`, { owner: schema, table }]));
    return [...tables.keys()].sort().flatMap((key): TuningFinding[] => {
      const { owner, table } = tables.get(key)!;
      const modified = this.planner.statistics.modifiedShare(owner, table);
      if (modified !== null && modified <= MOST_MODIFIED) return [];
      return [{ kind: 'STATISTICS', owner, table, indexed: this.planner.statistics.usableIndexes(owner, table).length > 0, stale: modified !== null }];
    });
  }

  private recommendedIndexes(statement: Statement, schema: string, requests: readonly AccessRequest[], original: ExecutionPlan, taskId: number): Recommendation | null {
    const planned = (assumed: readonly Candidate[]): ExecutionPlan => this.planner.generate(statement, '', '', schema, assumed);
    const chosen = this.bestCandidates(statement, requests, original, planned)
      .map((candidate, at) => ({ ...candidate, index: { ...candidate.index, name: indexName(taskId, at + 1) } }));
    if (chosen.length === 0) return null;
    const plan = planned(chosen);
    const benefit = 1 - publishedCost(plan) / publishedCost(original);
    if (benefit < SUFFICIENT_GAIN) return null;
    const indexes = chosen.map(({ schema: owner, table, key, index }) => ({ owner, table, name: index.name, key: keyText(key) }));
    return { plan, finding: { kind: 'INDEX', indexes, benefit } };
  }

  private bestCandidates(statement: Statement, requests: readonly AccessRequest[], original: ExecutionPlan, planned: (assumed: readonly Candidate[]) => ExecutionPlan): Candidate[] {
    const use = columnUseOf(statement);
    const chosen: Candidate[] = [];
    let best = original;
    const filtersFirst = [...requests].sort((left, right) => Number(left.conjuncts.length === 0) - Number(right.conjuncts.length === 0));
    for (const request of filtersFirst) {
      let found: Candidate | null = null;
      for (const key of candidateKeys(request, this.planner.statistics, use)) {
        const { schema, table } = request;
        const known = chosen.some(candidate => candidate.schema === schema && candidate.table === table && keyText(candidate.key) === keyText(key));
        const index = known ? null : this.planner.statistics.assumedIndex(schema, table, key, `${table}(${keyText(key)})`);
        if (index === null) continue;
        const candidate = { schema, table, key, index };
        const plan = planned([...chosen, candidate]);
        if (found === null ? statementCost(plan) < statementCost(best) : publishedCost(plan) <= publishedCost(best)) [best, found] = [plan, candidate];
      }
      if (found !== null) chosen.push(found);
    }
    return chosen.filter(({ index }) => best.nodes.some(({ objectName }) => objectName === index.name));
  }
}

function restructurings(plan: ExecutionPlan): TuningFinding[] {
  return plan.nodes.flatMap((node): TuningFinding[] => {
    if (node.operation === 'SORT UNIQUE' && plan.nodes.some(child => child.parentId === node.id && child.operation === 'UNION-ALL')) return [{ kind: 'UNION', line: node.id }];
    return node.operation === 'MERGE JOIN' && node.options === 'CARTESIAN' ? [{ kind: 'CARTESIAN PRODUCT', line: node.id }] : [];
  });
}
