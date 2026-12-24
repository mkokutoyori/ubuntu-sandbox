import { scanWords, type WordScan } from '../words';
import { parseGrammarTemplate, type GrammarItem } from './GrammarTemplate';

export interface GrammarContext {
  readonly line: string;
  readonly words: readonly string[];
  readonly typing: string;
}

export type GrammarProvider = (context: GrammarContext) => readonly string[];

export interface GrammarCompletion {
  readonly candidates: string[];
  readonly start: number;
  readonly slots: ReadonlyMap<string, string>;
}

type Expectation =
  | { readonly kind: 'word'; readonly spellings: readonly string[] }
  | { readonly kind: 'slot'; readonly name: string; readonly quoted: boolean }
  | { readonly kind: 'end' };

const PHRASE_STOP_WORDS: ReadonlySet<string> = new Set(['TO', 'ON', 'FROM']);

const SQL_WORDS: WordScan = { quotes: ["'", '"'], breakers: ';', separators: '', escape: null };

const sameWord = (typed: string, spellings: readonly string[]): boolean =>
  spellings.some((spelling) => spelling.toLowerCase() === typed.toLowerCase());

const stripOuterQuotes = (word: string): string => word.replace(/^(['"])(.*)\1$/, '$2');

export class GrammarCompleter {
  private readonly sentences: readonly (readonly GrammarItem[])[];
  private readonly providers: Readonly<Record<string, GrammarProvider>>;

  constructor(templates: readonly string[], providers: Readonly<Record<string, GrammarProvider>> = {}) {
    this.sentences = templates.map(parseGrammarTemplate);
    this.providers = providers;
  }

  complete(line: string): GrammarCompletion {
    const scanned = scanWords(line, SQL_WORDS);
    const words = scanned.done;
    const context: GrammarContext = { line, words, typing: scanned.typing };
    const expectations = this.sentences.flatMap((sentence) => this.walk(sentence, 0, words, () => []));
    const seen = new Set<string>();
    const candidates: string[] = [];
    const slots = new Map<string, string>();
    const offer = (text: string, slot?: string): void => {
      const key = text.toLowerCase();
      if (seen.has(key) || !key.startsWith(scanned.typing.toLowerCase())) return;
      seen.add(key);
      candidates.push(text);
      if (slot !== undefined) slots.set(text, slot);
    };
    for (const expected of expectations) {
      if (expected.kind === 'end') continue;
      if (expected.kind === 'word') {
        const spellings = scanned.typing === '' ? expected.spellings.slice(0, 1) : [...expected.spellings].sort((a, b) => a.length - b.length);
        for (const spelling of spellings) offer(spelling.toUpperCase());
        continue;
      }
      const provider = this.providers[expected.name];
      if (provider === undefined) continue;
      for (const value of provider(context)) offer(expected.quoted ? `'${stripOuterQuotes(value)}'` : value, expected.name);
    }
    return { candidates, start: scanned.typingStart, slots };
  }

  isComplete(line: string): boolean {
    const scanned = scanWords(line, SQL_WORDS);
    const words = scanned.typing === '' ? scanned.done : [...scanned.done, scanned.typing];
    const finished = (at: number): Expectation[] => (at === words.length ? [{ kind: 'end' }] : []);
    return this.sentences.some((sentence) => this.walk(sentence, 0, words, finished).some((expected) => expected.kind === 'end'));
  }

  private walk(
    items: readonly GrammarItem[],
    at: number,
    words: readonly string[],
    after: (at: number) => Expectation[],
  ): Expectation[] {
    if (items.length === 0) return after(at);
    const [head, ...rest] = items;
    const next = (to: number): Expectation[] => this.walk(rest, to, words, after);
    switch (head.kind) {
      case 'word':
        if (at === words.length) return [{ kind: 'word', spellings: head.spellings }];
        return sameWord(words[at], head.spellings) ? next(at + 1) : [];
      case 'slot':
        if (at === words.length) return [{ kind: 'slot', name: head.name, quoted: head.quoted }];
        if (!head.phrase) return next(at + 1);
        if (PHRASE_STOP_WORDS.has(words[at].toUpperCase())) return [];
        return [...next(at + 1), ...this.walk(items, at + 1, words, after)];
      case 'optional':
        return [...this.walk(head.sequence, at, words, next), ...next(at)];
      case 'repeat':
        return [
          ...next(at),
          ...this.walk(head.sequence, at, words, (to) => (to > at ? this.walk(items, to, words, after) : [])),
        ];
      case 'choice':
        return head.alternatives.flatMap((alternative) => this.walk(alternative, at, words, next));
    }
  }
}
