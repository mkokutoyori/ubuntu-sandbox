import type { WordCursor } from '../../acl/WordCursor';
import type { AsaPatterns, PatternReference } from './AsaPatterns';

export type Decision = boolean | undefined;

export interface Evidence { readonly id: string; readonly phrase: string }

export interface Criterion<Facts = unknown> {
  readonly words: string;
  readonly kind: string;
  readonly rank: number;
  readonly patterns: readonly PatternReference[];
  decide(facts: Facts): Decision;
  evidence?(facts: Facts): Evidence;
}

export interface MatchLine<Facts = unknown> { readonly negated: boolean; readonly criterion: Criterion<Facts> }

export type InspectedApplication = 'http' | 'ftp' | 'esmtp';

export interface AsaInspectClass {
  readonly id: number;
  readonly name: string;
  readonly application: InspectedApplication;
  readonly matchesAll: boolean;
  description?: string;
  readonly lines: MatchLine[];
}

export type CriterionParser = (words: WordCursor, patterns: AsaPatterns) => Criterion;

export const LONGEST_COUNT = 4294967295;

export const renderMatch = ({ negated, criterion }: MatchLine): string => `match ${negated ? 'not ' : ''}${criterion.words}`;

export const decideLine = <Facts>({ negated, criterion }: MatchLine<Facts>, facts: Facts): Decision => {
  const decision = criterion.decide(facts);
  return decision === undefined ? undefined : decision !== negated;
};

export const wholeNumber = (word: string): number | undefined => (/^\d{1,10}$/.test(word) && Number(word) <= LONGEST_COUNT ? Number(word) : undefined);

export const keywordOf = <T extends string>(names: readonly T[]) => (word: string): T | undefined => names.find((each) => each === word);

export function parsePattern(words: WordCursor, patterns: AsaPatterns): PatternReference {
  words.expect('regex');
  const classed = words.accept('class');
  return words.require((name) => { const reference = { name, classed }; return patterns.knows(reference) ? reference : undefined; });
}

export function parseThreshold(words: WordCursor): number {
  words.expect('gt');
  return words.require(wholeNumber);
}

export function keywordsUntilEnd<T extends string>(words: WordCursor, names: readonly T[]): readonly T[] {
  const chosen: T[] = [];
  do chosen.push(words.require(keywordOf(names))); while (!words.done());
  return [...new Set(chosen)];
}

export const beyond = (count: number, limit: number, settled: boolean): Decision => (count > limit ? true : settled ? false : undefined);
