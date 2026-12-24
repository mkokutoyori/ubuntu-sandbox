import { RMAN_KEYWORDS, RMAN_PHRASES } from './rmanGrammarTable';

export interface RmanToken {
  readonly name: string;
  readonly text: string;
  readonly index: number;
}

export type RmanLexeme = RmanToken | { readonly unrecognized: string; readonly index: number };

const PUNCTUATION: Readonly<Record<string, string>> = {
  ',': 'comma', '.': 'dot', ':': 'colon', '=': 'equal', '_': 'underscore', ';': ';', '(': '(', ')': ')', '{': '{', '}': '}', '@': '@',
};

const LEXEME = /\s+|#[^\n]*|'[^']*(?:'|$)|"[^"]*(?:"|$)|<<<|\d+|[A-Za-z]\w*|[^]/y;

const OBJECT_NAME = /[A-Za-z\u0080-\uffff][^\s;.@'"{}]*/y;
const FILE_NAME = /[^\s;'"=,(){}#]+/y;

const KEYWORDS: ReadonlySet<string> = new Set(RMAN_KEYWORDS.split(' '));

interface Phrase {
  readonly words: readonly string[];
  readonly name: string;
}

const PHRASES_BY_FIRST_WORD: ReadonlyMap<string, readonly Phrase[]> = phrasesByFirstWord();

function phrasesByFirstWord(): Map<string, Phrase[]> {
  const found = new Map<string, Phrase[]>();
  for (const [spelling, name] of Object.entries(RMAN_PHRASES)) {
    const words = spelling.split(' ');
    found.set(words[0], [...(found.get(words[0]) ?? []), { words, name }]);
  }
  for (const phrases of found.values()) phrases.sort((left, right) => right.words.length - left.words.length);
  return found;
}

export const THE_WORD_IDENTIFIER = 'the word identifier';

function nameOf(text: string): string {
  if (text[0] === "'") return 'single-quoted-string';
  if (text[0] === '"') return 'double-quoted-string';
  if (/^\d+$/.test(text)) return 'integer';
  const word = text.toLowerCase();
  if (word === 'identifier') return THE_WORD_IDENTIFIER;
  return word === '<<<' || KEYWORDS.has(word) ? word : 'identifier';
}

function isRecognized(lexeme: RmanLexeme): lexeme is RmanToken {
  return 'name' in lexeme;
}

function namePatternAfter(before: readonly RmanLexeme[]): RegExp | null {
  const words = before.map(lexeme => (isRecognized(lexeme) ? lexeme.name : ''));
  const last = words[words.length - 1] === 'equal' ? words[words.length - 2] : words[words.length - 1];
  switch (words[0]) {
    case 'desc':
    case 'describe': return OBJECT_NAME;
    case 'spool': return ['log', 'trace', 'msglog', 'to'].includes(last) ? FILE_NAME : null;
    case 'startup': return last === 'pfile' ? FILE_NAME : null;
    case 'import': return last === 'catalog' ? FILE_NAME : null;
    case 'restore': return last === 'destination' && words.includes('datapump') ? FILE_NAME : null;
    default: return null;
  }
}

function lexemeAt(source: string, index: number, before: readonly RmanLexeme[]): { readonly text: string; readonly named: boolean } {
  const name = /\s|#/.test(source[index]) ? null : namePatternAfter(before);
  for (const pattern of name === null ? [LEXEME] : [name, LEXEME]) {
    pattern.lastIndex = index;
    const text = pattern.exec(source)?.[0];
    if (text !== undefined) return { text, named: pattern === name };
  }
  return { text: source[index], named: false };
}

function simpleLexemes(source: string): RmanLexeme[] {
  const lexemes: RmanLexeme[] = [];
  for (let index = 0, length = 0; index < source.length; index += length) {
    const { text, named } = lexemeAt(source, index, lexemes);
    length = text.length;
    if (/^(?:\s|#)/.test(text)) continue;
    if (named) lexemes.push({ name: nameOf(text), text, index });
    else if (text.length > 1 || /^\w$/.test(text) ? text[0] !== '_' : text === "'" || text === '"') lexemes.push({ name: nameOf(text), text, index });
    else if (PUNCTUATION[text] !== undefined) lexemes.push({ name: PUNCTUATION[text], text, index });
    else lexemes.push({ unrecognized: text, index });
  }
  return lexemes;
}

function phraseAt(lexemes: readonly RmanLexeme[], at: number): Phrase | undefined {
  const first = lexemes[at];
  if (!isRecognized(first)) return undefined;
  return PHRASES_BY_FIRST_WORD.get(first.text.toLowerCase())?.find(({ words }) => words.every((word, offset) => {
    const lexeme = lexemes[at + offset];
    return lexeme !== undefined && isRecognized(lexeme) && lexeme.text.toLowerCase() === word;
  }));
}

const SPELLING_BY_PHRASE: ReadonlyMap<string, readonly string[]> = new Map(
  [...PHRASES_BY_FIRST_WORD.values()].flat().map(({ name, words }): [string, readonly string[]] => [name, words]),
);

export function wordsOf(terminal: string): readonly string[] {
  return terminal === THE_WORD_IDENTIFIER ? ['identifier'] : (SPELLING_BY_PHRASE.get(terminal) ?? [terminal]);
}

export function rmanLexemes(source: string): RmanLexeme[] {
  const simple = simpleLexemes(source);
  const lexemes: RmanLexeme[] = [];
  for (let at = 0; at < simple.length; at++) {
    const phrase = phraseAt(simple, at);
    if (phrase === undefined) { lexemes.push(simple[at]); continue; }
    const last = simple[at + phrase.words.length - 1];
    const { index } = simple[at];
    lexemes.push({ name: phrase.name, text: source.slice(index, last.index + phrase.words[phrase.words.length - 1].length), index });
    at += phrase.words.length - 1;
  }
  return lexemes;
}

export function wordsThatMayBeginAPhrase(source: string): number {
  const words = simpleLexemes(source).map(lexeme => (isRecognized(lexeme) ? lexeme.text.toLowerCase() : ''));
  for (let length = Math.min(4, words.length); length > 0; length--) {
    const tail = words.slice(-length);
    const phrases = PHRASES_BY_FIRST_WORD.get(tail[0]) ?? [];
    if (phrases.some(phrase => phrase.words.length > length && tail.every((word, offset) => phrase.words[offset] === word))) return length;
  }
  return 0;
}
