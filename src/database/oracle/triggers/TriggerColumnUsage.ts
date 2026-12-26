import type { OracleCatalog } from '../OracleCatalog';
import type { TriggerColumnUsage, TriggerMeta } from '../../engine/storage/BaseStorage';
import { PlsqlLexParseError, tokenizePlsql, type PlsqlToken } from '../plsql/PlsqlLexer';
import { CorrelationNames } from './CorrelationNames';

export interface RoutineParameter {
  readonly name: string;
  readonly mode: string;
}

export type ParametersOf = (routine: string) => readonly RoutineParameter[] | undefined;

type Direction = 'IN' | 'OUT';

const BIND_LENGTH = 4;
const UNUSED = 'NONE';
const STATEMENT_OPENERS = new Set([';', 'BEGIN', 'THEN', 'ELSE', 'LOOP', '>>']);
const TARGETED_BY_INTO = new Set(['INSERT', 'MERGE']);

const upperAt = (tokens: readonly PlsqlToken[], index: number): string => tokens[index]?.upper ?? '';
const isBindAt = (tokens: readonly PlsqlToken[], index: number): boolean =>
  upperAt(tokens, index) === ':' && tokens[index + 1]?.type === 'ident' && upperAt(tokens, index + 2) === '.' && tokens[index + 3]?.type === 'ident';

function isIntoTarget(tokens: readonly PlsqlToken[], index: number): boolean {
  let first = index;
  while (upperAt(tokens, first - 1) === ',' && isBindAt(tokens, first - 1 - BIND_LENGTH)) first -= 1 + BIND_LENGTH;
  return upperAt(tokens, first - 1) === 'INTO' && !TARGETED_BY_INTO.has(upperAt(tokens, first - 2));
}

function callAround(tokens: readonly PlsqlToken[], index: number): { routine: string; position: number } | null {
  let depth = 0;
  let position = 0;
  for (let at = index - 1; at >= 0; at--) {
    const text = upperAt(tokens, at);
    if (text === ';') return null;
    if (text === ')') depth++;
    else if (text === ',' && depth === 0) position++;
    else if (text === '(' && depth-- === 0) {
      let start = at - 1;
      while (upperAt(tokens, start - 1) === '.') start -= 2;
      return tokens[start]?.type === 'ident' ? { routine: tokens.slice(start, at).map(token => token.upper).join(''), position } : null;
    }
  }
  return null;
}

function directionsAt(tokens: readonly PlsqlToken[], index: number, parametersOf: ParametersOf): readonly Direction[] {
  const before = upperAt(tokens, index - 1);
  const after = upperAt(tokens, index + BIND_LENGTH);
  if (after === ':=' && (index === 0 || STATEMENT_OPENERS.has(before))) return ['OUT'];
  if (isIntoTarget(tokens, index)) return ['OUT'];
  const named = before === '=>' ? upperAt(tokens, index - 2) : null;
  if ((after !== ',' && after !== ')') || (before !== '(' && before !== ',' && named === null)) return ['IN'];
  const call = callAround(tokens, index);
  const parameters = call === null ? undefined : parametersOf(call.routine);
  const mode = (named === null ? parameters?.[call!.position] : parameters?.find(parameter => parameter.name.toUpperCase() === named))?.mode ?? 'IN';
  return mode.split(' ') as Direction[];
}

function tokensOf(body: string): PlsqlToken[] {
  try {
    return tokenizePlsql(body);
  } catch (unreadable) {
    if (unreadable instanceof PlsqlLexParseError) return [];
    throw unreadable;
  }
}

export function triggerColumnUsage(trigger: TriggerMeta, columns: readonly string[], parametersOf: ParametersOf): TriggerColumnUsage[] {
  const names = new CorrelationNames(trigger.referencing?.newName, trigger.referencing?.oldName);
  const listed = new Set((trigger.updateColumns ?? []).map(column => column.toUpperCase()));
  const seen = new Map<string, Set<string>>([...listed].map(column => [column, new Set<string>()]));
  const tokens = tokensOf(trigger.body);
  tokens.forEach((_, index) => {
    if (!isBindAt(tokens, index)) return;
    const image = names.imageOf(tokens[index + 1].upper);
    const column = tokens[index + 3].upper.replace(/"/g, '');
    if (image === null || !columns.includes(column)) return;
    const uses = seen.get(column) ?? new Set<string>();
    if (trigger.valid !== false) directionsAt(tokens, index, parametersOf).forEach(direction => uses.add(`${image} ${direction}`));
    seen.set(column, uses);
  });
  const worded = (uses: ReadonlySet<string>): string => ['NEW', 'OLD'].flatMap(image => {
    const directions = ['IN', 'OUT'].filter(direction => uses.has(`${image} ${direction}`));
    return directions.length === 0 ? [] : [`${image} ${directions.join(' ')}`];
  }).join(' ') || UNUSED;
  return [...seen].filter(([column]) => columns.includes(column)).map(([column, uses]) => ({ column, listed: listed.has(column), usage: worded(uses) }));
}

export function parametersOfRoutines(catalog: OracleCatalog, owner: string): ParametersOf {
  const units = catalog.getStoredUnits();
  const members = catalog.getPackageMembers();
  return routine => {
    const path = routine.split('.');
    const [name, container] = [path[path.length - 1], path[path.length - 2]];
    return units.find(unit => unit.name.toUpperCase() === name && unit.schema === (container ?? owner))?.parameters
      ?? members.find(member => member.member === name && member.pkg === container)?.params;
  };
}
