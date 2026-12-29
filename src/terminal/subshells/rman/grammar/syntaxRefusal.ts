import { expectedAt, rootState, stateAfter, type RmanGrammarRoot } from './RmanGrammar';
import { THE_WORD_IDENTIFIER, rmanLexemes, wordsThatMayBeginAPhrase, type RmanLexeme } from './RmanLexer';
import { RMAN_ERRORS, rmanMessage, rmanStack } from '../core/RmanMessages';
import { isLineCommand } from '../core/statementReader';
import type { RmanError } from '../core/RmanError';

export interface SourcePosition {
  readonly line: number;
  readonly column: number;
}

export type StatementEnd = ';' | 'newline' | '}' | 'unfinished';

export interface SyntaxRefusal {
  readonly found: string;
  readonly index: number;
  readonly expected?: string;
  readonly badIdentifier?: string;
}

export const HANDED_TO_ANOTHER_READER: ReadonlySet<string> = new Set([
  'alter', 'analyze', 'associate statistics', 'audit', 'begin', 'call', 'comment', 'commit', 'create', 'declare', 'delete from', 'disassociate statistics', 'drop', 'explain plan',
  'flashback table', 'grant', 'insert', 'lock', 'merge', 'noaudit', 'purge', 'rename', 'revoke', 'rollback', 'savepoint', 'select', 'set constraint', 'set role', 'set transaction', 'truncate', 'update',
  '@', 'connect', 'exit', 'quit',
]);

export const CONNECTION_ROLES = 'auxiliary, catalog, target';

export const REFUSED_IN_A_BLOCK: ReadonlySet<string> = new Set(['connect', 'exit', 'quit']);

function handedToAnotherReader(terminal: string, state: number, root: RmanGrammarRoot): boolean {
  if (!HANDED_TO_ANOTHER_READER.has(terminal)) return false;
  if (state === rootState(root)) return root === 'prompt' || !REFUSED_IN_A_BLOCK.has(terminal);
  return state === stateAfter(rootState(root), 'sql');
}

function connectionRefusal(role: RmanLexeme | undefined, source: string, end: StatementEnd): SyntaxRefusal | null {
  if (role === undefined) return end === 'unfinished' ? null : { found: end, index: source.length, expected: CONNECTION_ROLES };
  if ('unrecognized' in role) return { found: role.unrecognized, index: role.index };
  if (CONNECTION_ROLES.split(', ').includes(role.name)) return null;
  return { found: role.name, index: role.index, expected: CONNECTION_ROLES, ...(role.name === 'identifier' ? { badIdentifier: role.text } : {}) };
}

export function syntaxRefusal(source: string, root: RmanGrammarRoot, end: StatementEnd): SyntaxRefusal | null {
  const lexemes = rmanLexemes(source);
  const undecided = end === 'unfinished' ? wordsThatMayBeginAPhrase(source) : 0;
  let state = rootState(root);
  for (const [at, lexeme] of (undecided === 0 ? lexemes : lexemes.slice(0, -undecided)).entries()) {
    if ('unrecognized' in lexeme) return { found: lexeme.unrecognized, index: lexeme.index };
    const next = stateAfter(state, lexeme.name);
    if (next === undefined) {
      if (handedToAnotherReader(lexeme.name, state, root)) return lexeme.name === 'connect' ? connectionRefusal(lexemes[at + 1], source, end) : null;
      return {
        found: lexeme.name === THE_WORD_IDENTIFIER ? 'identifier' : lexeme.name,
        index: lexeme.index,
        expected: expectedAt(state),
        ...(lexeme.name === 'identifier' ? { badIdentifier: lexeme.text } : {}),
      };
    }
    if (lexeme.name === '{') return null;
    state = next;
  }
  if (end === 'unfinished') return null;
  const expected = expectedAt(state);
  const accepted = expected.split(', ');
  return accepted.includes(end) || (end === 'newline' && accepted.includes(';')) ? null : { found: end, index: source.length, expected };
}

function errorAt(refusal: SyntaxRefusal, at: SourcePosition): RmanError {
  if (refusal.expected === undefined) {
    return rmanStack(RMAN_ERRORS.RMAN_00558, RMAN_ERRORS.RMAN_01006, rmanMessage(RMAN_ERRORS.RMAN_02001, refusal.found));
  }
  return rmanStack(
    RMAN_ERRORS.RMAN_00558,
    rmanMessage(RMAN_ERRORS.RMAN_01009_FOUND_KEYWORD, refusal.found, refusal.expected),
    ...(refusal.badIdentifier === undefined ? [] : [rmanMessage(RMAN_ERRORS.RMAN_01008_BAD_IDENTIFIER, refusal.badIdentifier)]),
    rmanMessage(RMAN_ERRORS.RMAN_01007_AT, at.line, at.column),
  );
}

function positionOf(index: number, source: string, start: SourcePosition): SourcePosition {
  const before = source.slice(0, index).split('\n');
  const { length } = before[before.length - 1];
  return before.length === 1 ? { line: start.line, column: start.column + length } : { line: start.line + before.length - 1, column: length + 1 };
}

const START_OF_INPUT: SourcePosition = { line: 1, column: 1 };

function statementError(source: string, root: RmanGrammarRoot, start: SourcePosition): RmanError | null {
  const terminated = source.trimEnd().endsWith(';');
  const body = terminated ? source.trimEnd().slice(0, -1) : source;
  return errorBefore(body, root, start, terminated || !isLineCommand(body) ? ';' : 'newline');
}

function errorBefore(body: string, root: RmanGrammarRoot, start: SourcePosition, end: StatementEnd, endsAt?: SourcePosition): RmanError | null {
  const refusal = syntaxRefusal(body, root, end);
  if (refusal === null) return null;
  return errorAt(refusal, refusal.index === body.length && endsAt !== undefined ? endsAt : positionOf(refusal.index, body, start));
}

export function promptSyntaxError(source: string): RmanError | null {
  return statementError(source, 'prompt', START_OF_INPUT);
}

export function blockSyntaxError(source: string, line: number, column: number): RmanError | null {
  return source.trim() === '' ? null : statementError(source, 'block', { line, column });
}

export function openingSyntaxError(source: string): RmanError | null {
  return errorBefore(source, 'prompt', START_OF_INPUT, 'unfinished');
}

export function braceSyntaxError(unterminated: string, start: SourcePosition, brace: SourcePosition): RmanError | null {
  return errorBefore(unterminated, 'block', start, '}', brace);
}

export function isRefusedBeforeItsEnd(source: string, root: RmanGrammarRoot): boolean {
  return syntaxRefusal(source, root, 'unfinished') !== null;
}

export function expectedAfter(source: string, root: RmanGrammarRoot): string {
  const refusal = syntaxRefusal(source, root, '}');
  return refusal?.expected ?? ';';
}
