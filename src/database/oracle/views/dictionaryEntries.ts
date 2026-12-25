import dictionary from './dictionary19c.json';

const commentOfFixedView = (name: string): string => `Synonym for ${name.replace('$', '_$')}`;

const comments: Readonly<Record<string, string | null>> = dictionary.comments;

export const DICTIONARY_ENTRIES: readonly (readonly [string, string | null])[] = [
  ...Object.entries(comments),
  ...dictionary.fixedViews.filter((name) => !(name in comments)).map((name) => [name, commentOfFixedView(name)] as const),
].sort(([left], [right]) => (left < right ? -1 : 1));
