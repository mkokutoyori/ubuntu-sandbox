export const LOCALE_VARIABLES = [
  'LANG', 'LANGUAGE', 'LC_CTYPE', 'LC_NUMERIC', 'LC_TIME', 'LC_COLLATE',
  'LC_MONETARY', 'LC_MESSAGES', 'LC_PAPER', 'LC_NAME', 'LC_ADDRESS',
  'LC_TELEPHONE', 'LC_MEASUREMENT', 'LC_IDENTIFICATION',
] as const;

export type LocaleVariable = (typeof LOCALE_VARIABLES)[number];
export type LocaleSettings = ReadonlyMap<LocaleVariable, string>;

export const localeAssignments = (settings: LocaleSettings): string[] =>
  LOCALE_VARIABLES.flatMap((name) => (settings.has(name) ? [`${name}=${settings.get(name)}`] : []));

export function simplifiedLocale(settings: LocaleSettings): LocaleSettings {
  const lang = settings.get('LANG');
  return new Map([...settings].filter(([name, value]) => name === 'LANG' || (value !== '' && value !== lang)));
}
