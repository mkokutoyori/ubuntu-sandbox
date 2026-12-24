export type LocaleCategory =
  | 'LC_CTYPE' | 'LC_NUMERIC' | 'LC_TIME' | 'LC_COLLATE' | 'LC_MONETARY' | 'LC_MESSAGES'
  | 'LC_PAPER' | 'LC_NAME' | 'LC_ADDRESS' | 'LC_TELEPHONE' | 'LC_MEASUREMENT' | 'LC_IDENTIFICATION';

const POSIX_LOCALE = 'C';

export function localeCategory(environment: Readonly<Record<string, string | undefined>>, category: LocaleCategory): string {
  return environment.LC_ALL || environment[category] || environment.LANG || POSIX_LOCALE;
}

export function isUtf8Locale(locale: string): boolean {
  return /utf-?8/i.test(locale);
}
