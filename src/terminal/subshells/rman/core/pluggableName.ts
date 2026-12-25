import type { RmanError } from './RmanError';
import type { IRmanOracleContext } from '../integration/IRmanOracleContext';
import { RMAN_ERRORS, rmanMessage, rmanStack } from './RmanMessages';
import { formatFailureTime, rmanWall } from './pureUtils';
import { rmanLexemes } from '../grammar/RmanLexer';

const CONTAINER_VERBS: ReadonlySet<string> = new Set(['backup', 'restore', 'recover', 'validate', 'list', 'crosscheck', 'delete', 'change', 'report', 'switch', 'flashback']);
const NAMES: ReadonlySet<string> = new Set(['identifier', 'double-quoted-string', 'single-quoted-string']);
const CHANGE_ACTIONS: ReadonlySet<string> = new Set(['available', 'unavailable', 'uncatalog', 'crosscheck', 'validate', 'delete']);

export interface ContainerDatabaseNamed {
  readonly verb: string;
  readonly action: string;
  readonly name: string | null;
}

export function containerDatabaseNamed(statement: string): ContainerDatabaseNamed | null {
  const tokens = rmanLexemes(statement).flatMap(lexeme => ('name' in lexeme ? [lexeme] : []));
  const words = tokens.map(token => token.name);
  const verb = words[0];
  if (!CONTAINER_VERBS.has(verb) || words.includes('incarnation') || words.includes('until')) return null;
  const root = words.indexOf('database root');
  const named = words.findIndex((word, at) => NAMES.has(word) && words[at - 1] === 'database');
  if (named < 0 && root < 0) return null;
  const action = verb === 'change' ? words.find(word => CHANGE_ACTIONS.has(word)) ?? 'KEEP' : verb === 'switch' ? 'switch to copy' : verb;
  return { verb, action, name: named < 0 ? null : tokens[named].text.replace(/^(['"])(.*)\1$/, '$2').toUpperCase() };
}

function isContainerDatabase(ctx: IRmanOracleContext): boolean {
  return ctx.getSpfileParam?.('enable_pluggable_database')?.toUpperCase() === 'TRUE';
}

export function containerDatabaseRefusal(ctx: IRmanOracleContext, name: string | null): string | null {
  if (!isContainerDatabase(ctx)) return RMAN_ERRORS.RMAN_07537;
  return name === null ? null : rmanMessage(RMAN_ERRORS.RMAN_06813, name);
}

export function containerDatabaseError(ctx: IRmanOracleContext, action: string, refusal: string): RmanError {
  return rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, action, formatFailureTime(rmanWall(ctx))), refusal);
}
