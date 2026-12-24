import { fnmatch } from '../../fs/Glob';
import { isGlob, unitNameIsValid } from '../UnitName';
import type { UnitInspector } from '../properties/UnitInspector';
import type { UnitRelation } from '../properties/UnitProperties';
import type { AnalyzeOutcome } from './AnalyzeListings';

export type GraphedDependencies = 'all' | 'order' | 'require';

export interface DotRequest {
  readonly patterns: readonly string[];
  readonly from: readonly string[];
  readonly to: readonly string[];
  readonly dependencies: GraphedDependencies;
  readonly onTerminal: boolean;
}

const ORDER_EDGES: ReadonlyArray<readonly [UnitRelation, string]> = [['After', 'green']];
const REQUIREMENT_EDGES: ReadonlyArray<readonly [UnitRelation, string]> = [
  ['Requires', 'black'], ['Requisite', 'darkblue'], ['Wants', 'grey66'], ['Conflicts', 'red'],
];
const EDGES: Readonly<Record<GraphedDependencies, ReadonlyArray<readonly [UnitRelation, string]>>> = {
  all: [...ORDER_EDGES, ...REQUIREMENT_EDGES], order: ORDER_EDGES, require: REQUIREMENT_EDGES,
};
const LEGEND = `   Color legend: black     = Requires
                 dark blue = Requisite
                 dark grey = Wants
                 red       = Conflicts
                 green     = After`;
const ADVICE = `-- You probably want to process this output with graphviz' dot tool.
-- Try a shell pipeline like 'systemd-analyze dot | dot -Tsvg > systemd.svg'!`;

const matches = (patterns: readonly string[], id: string): boolean => patterns.some((pattern) => fnmatch(pattern, id));

export function dependencyDot(request: DotRequest, units: readonly string[], inspector: UnitInspector): AnalyzeOutcome {
  const unknown = [...request.patterns, ...request.from, ...request.to].find((pattern) => !isGlob(pattern) && !unitNameIsValid(pattern));
  if (unknown !== undefined) return { output: '', stderr: `Failed to get ID: Unit name ${unknown} is not valid.`, exitCode: 1 };
  const expanded = (patterns: readonly string[]): string[] => patterns.flatMap((pattern) => (
    isGlob(pattern) ? [pattern] : [...new Set([pattern, inspector.facts(pattern, 'pretty').id])]));
  const [patterns, from, to] = [request.patterns, request.from, request.to].map(expanded);
  const edges = units.flatMap((id) => {
    const named = matches(patterns, id);
    if (from.length > 0 && !named && !matches(from, id)) return [];
    const { relations } = inspector.facts(id, 'pretty');
    return EDGES[request.dependencies].flatMap(([relation, color]) => relations(relation).filter((other) => {
      const otherNamed = matches(patterns, other);
      if (to.length > 0 && !otherNamed && !matches(to, other)) return false;
      return patterns.length === 0 || named || otherNamed;
    }).map((other) => `\t"${id}"->"${other}" [color="${color}"];`));
  });
  return { output: ['digraph systemd {', ...edges, '}'].join('\n'), stderr: request.onTerminal ? `${LEGEND}\n${ADVICE}` : LEGEND, exitCode: 0 };
}
