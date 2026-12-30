export type LocaleCategory =
  | 'LC_CTYPE' | 'LC_NUMERIC' | 'LC_TIME' | 'LC_COLLATE' | 'LC_MONETARY' | 'LC_MESSAGES'
  | 'LC_PAPER' | 'LC_NAME' | 'LC_ADDRESS' | 'LC_TELEPHONE' | 'LC_MEASUREMENT' | 'LC_IDENTIFICATION';

export const POSIX_LOCALE = 'C';

export function localeCategory(environment: Readonly<Record<string, string | undefined>>, category: LocaleCategory): string {
  return environment.LC_ALL || environment[category] || environment.LANG || POSIX_LOCALE;
}

export function isUtf8Locale(locale: string): boolean {
  return /utf-?8/i.test(locale);
}

export type Collation = (left: string, right: string) => number;

const inByteOrder: Collation = (left, right) => (left < right ? -1 : left > right ? 1 : 0);
const inDictionaryOrder: Collation = (left, right) => left.localeCompare(right, 'en');

export function collationOf(environment: Readonly<Record<string, string | undefined>>): Collation {
  const asked = environment.LC_ALL || environment.LC_COLLATE || environment.LANG;
  return asked !== undefined && /^(?:C|POSIX)(?:\.|$)/.test(asked) ? inByteOrder : inDictionaryOrder;
}
