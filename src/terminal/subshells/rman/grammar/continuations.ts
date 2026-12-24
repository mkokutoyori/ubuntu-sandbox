import { expectedAt, rootState, stateAfter, terminalsAt, type RmanGrammarRoot } from './RmanGrammar';
import { rmanLexemes, wordsOf, wordsThatMayBeginAPhrase, type RmanLexeme } from './RmanLexer';
import { CONNECTION_ROLES, HANDED_TO_ANOTHER_READER, REFUSED_IN_A_BLOCK } from './syntaxRefusal';

export interface Continuations {
  readonly words: readonly string[];
  readonly unlisted: readonly string[];
  readonly acceptsAValue: boolean;
  readonly before: readonly string[];
}

const VALUES: ReadonlySet<string> = new Set(['identifier', 'integer', 'single-quoted-string', 'double-quoted-string']);

const PUNCTUATION: ReadonlySet<string> = new Set(['comma', 'equal', 'colon', 'dot', 'newline', 'underscore']);

const NAMES: ReadonlySet<string> = new Set([...VALUES, ...PUNCTUATION]);

function terminalNames(lexemes: readonly RmanLexeme[]): string[] {
  return lexemes.map(lexeme => ('name' in lexeme ? lexeme.name : ''));
}

function stateAfterAll(names: readonly string[], root: RmanGrammarRoot): number | undefined {
  return names.reduce<number | undefined>((state, name) => (state === undefined ? undefined : stateAfter(state, name)), rootState(root));
}

function terminalsAfter(names: readonly string[], root: RmanGrammarRoot): readonly string[] {
  if (names.length === 1 && names[0] === 'connect' && root === 'prompt') return CONNECTION_ROLES.split(', ');
  const state = stateAfterAll(names, root);
  if (state === undefined) return [];
  const handedOver = names.length > 0 ? [] : [...HANDED_TO_ANOTHER_READER].filter(word => root === 'prompt' || !REFUSED_IN_A_BLOCK.has(word));
  return [...terminalsAt(state), ...handedOver];
}

function unlistedAmong(terminals: readonly string[], names: readonly string[], root: RmanGrammarRoot): string[] {
  const state = stateAfterAll(names, root);
  if (state === undefined) return [];
  const listed = new Set(expectedAt(state).split(', '));
  return terminals.filter(terminal => !listed.has(terminal) && !HANDED_TO_ANOTHER_READER.has(terminal)).map(terminal => wordsOf(terminal)[0]);
}

export function continuationsAfter(source: string, root: RmanGrammarRoot): Continuations {
  const lexemes = rmanLexemes(source);
  const names = terminalNames(lexemes);
  const terminals = terminalsAfter(names, root);
  const begun = wordsThatMayBeginAPhrase(source);
  const typed = names.slice(names.length - begun);
  const phrases = begun === 0 ? [] : terminalsAfter(names.slice(0, -begun), root)
    .map(wordsOf)
    .filter(words => words.length > begun && typed.every((word, at) => words[at] === word))
    .map(words => words[begun]);
  const words = [...terminals.filter(terminal => !NAMES.has(terminal)).map(terminal => wordsOf(terminal)[0]), ...phrases];
  return {
    words: [...new Set(words.filter(word => /^[a-z]/.test(word)))],
    unlisted: unlistedAmong(terminals, names, root).filter(word => !phrases.includes(word)),
    acceptsAValue: terminals.some(terminal => VALUES.has(terminal)),
    before: names,
  };
}

export function qualifiedWord(before: readonly string[]): readonly string[] {
  const last = before.map(name => !NAMES.has(name)).lastIndexOf(true);
  return before.slice(Math.max(0, last - 1), last + 1);
}
