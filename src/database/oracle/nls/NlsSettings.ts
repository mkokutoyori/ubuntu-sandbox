import { OracleError } from '../../engine/types/DatabaseError';
import { ORACLE_ERRORS, oracleErrorCode } from '../OracleConfig';
import { tokenizeDateFormat, type DateTextLocale } from '../functions/dateFormatModel';
import { ISO_CURRENCY_CODES, LANGUAGES, SORTS, TERRITORIES } from './NlsData';
import type { ClientNls } from './ClientNls';

export interface NumberLocale {
  readonly decimal: string;
  readonly group: string;
  readonly currency: string;
  readonly dualCurrency: string;
  readonly isoCurrency: string;
}

export const DEFAULT_NUMBER_LOCALE: NumberLocale = { decimal: '.', group: ',', currency: '$', dualCurrency: '$', isoCurrency: 'USD' };

export const NLS_SESSION_PARAMETER_ORDER = [
  'NLS_LANGUAGE', 'NLS_TERRITORY', 'NLS_CURRENCY', 'NLS_ISO_CURRENCY', 'NLS_NUMERIC_CHARACTERS', 'NLS_CALENDAR', 'NLS_DATE_FORMAT',
  'NLS_DATE_LANGUAGE', 'NLS_SORT', 'NLS_TIME_FORMAT', 'NLS_TIMESTAMP_FORMAT', 'NLS_TIME_TZ_FORMAT', 'NLS_TIMESTAMP_TZ_FORMAT',
  'NLS_DUAL_CURRENCY', 'NLS_COMP', 'NLS_LENGTH_SEMANTICS', 'NLS_NCHAR_CONV_EXCP',
] as const;

export type NlsParameterName = typeof NLS_SESSION_PARAMETER_ORDER[number];

const CALENDARS: readonly string[] = ['Gregorian', 'Persian', 'Thai Buddha', 'ROC Official', 'Arabic Hijrah', 'English Hijrah', 'Ethiopian', 'Japanese Imperial'];
const COMPARISONS: readonly string[] = ['BINARY', 'LINGUISTIC', 'ANSI'];
const LENGTH_SEMANTICS: readonly string[] = ['BYTE', 'CHAR'];
const BOOLEANS: readonly string[] = ['TRUE', 'FALSE'];

const invalidEnvironment = () => new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_12705), ORACLE_ERRORS.ORA_12705.replace(/^ORA-\d+: /, ''));

function oneOf(value: string, allowed: readonly string[]): string {
  const found = allowed.find(candidate => candidate.toUpperCase() === value.toUpperCase());
  if (found === undefined) throw invalidEnvironment();
  return found;
}

function dateFormat(value: string, subject: 'date' | 'timestamp'): string {
  if (value === '') throw invalidEnvironment();
  tokenizeDateFormat(value, subject);
  return value;
}

function sortName(value: string): string {
  const sensitivity = /_(CI|AI)$/i.exec(value);
  const base = sensitivity === null ? value : value.slice(0, sensitivity.index);
  const known = oneOf(base, SORTS);
  return sensitivity === null ? known : known + sensitivity[0].toUpperCase();
}

function numericCharacters(value: string): string {
  const characters = [...value];
  if (characters.length !== 2 || characters[0] === characters[1] || characters.some(character => /[0-9]/.test(character))) throw invalidEnvironment();
  return value;
}

function nonEmpty(value: string): string {
  if (value === '') throw invalidEnvironment();
  return value;
}

const VALIDATORS: Readonly<Record<NlsParameterName, (value: string) => string>> = {
  NLS_LANGUAGE: value => oneOf(value, Object.keys(LANGUAGES)),
  NLS_TERRITORY: value => oneOf(value, Object.keys(TERRITORIES)),
  NLS_CURRENCY: nonEmpty,
  NLS_ISO_CURRENCY: value => oneOf(value, Object.keys(TERRITORIES)),
  NLS_NUMERIC_CHARACTERS: numericCharacters,
  NLS_CALENDAR: value => oneOf(value, CALENDARS),
  NLS_DATE_FORMAT: value => dateFormat(value, 'date'),
  NLS_DATE_LANGUAGE: value => oneOf(value, Object.keys(LANGUAGES)),
  NLS_SORT: sortName,
  NLS_TIME_FORMAT: value => dateFormat(value, 'timestamp'),
  NLS_TIMESTAMP_FORMAT: value => dateFormat(value, 'timestamp'),
  NLS_TIME_TZ_FORMAT: value => dateFormat(value, 'timestamp'),
  NLS_TIMESTAMP_TZ_FORMAT: value => dateFormat(value, 'timestamp'),
  NLS_DUAL_CURRENCY: nonEmpty,
  NLS_COMP: value => oneOf(value, COMPARISONS),
  NLS_LENGTH_SEMANTICS: value => oneOf(value, LENGTH_SEMANTICS),
  NLS_NCHAR_CONV_EXCP: value => oneOf(value, BOOLEANS),
};

export function validatedNlsValue(name: NlsParameterName, raw: string): string {
  return VALIDATORS[name](raw);
}

const SENT_ONLY_WHEN_OVERRIDDEN: ReadonlySet<NlsParameterName> = new Set(['NLS_LENGTH_SEMANTICS', 'NLS_NCHAR_CONV_EXCP']);

export function nlsEnvironmentText(environment: Readonly<Record<string, string>> = new NlsSettings().snapshot()): string {
  return NLS_SESSION_PARAMETER_ORDER.map(name => `${name}='${environment[name]}'`).join(' ');
}

export function isNlsParameter(name: string): name is NlsParameterName {
  return (NLS_SESSION_PARAMETER_ORDER as readonly string[]).includes(name);
}

export class NlsSettings {
  private readonly effective = new Map<string, string>();
  private readonly typed = new Map<string, string>();
  private readonly sessionParameters = new Map<string, string>();

  constructor() {
    this.setLanguageDefaults('AMERICAN');
    this.setTerritoryDefaults('AMERICA');
    this.effective.set('NLS_LANGUAGE', 'AMERICAN');
    this.effective.set('NLS_TERRITORY', 'AMERICA');
    this.effective.set('NLS_COMP', 'BINARY');
    this.effective.set('NLS_LENGTH_SEMANTICS', 'BYTE');
    this.effective.set('NLS_NCHAR_CONV_EXCP', 'FALSE');
  }

  get(name: NlsParameterName): string {
    return this.effective.get(name) as string;
  }

  set(name: NlsParameterName, value: string): void {
    this.effective.set(name, value);
  }

  snapshot(): Readonly<Record<string, string>> {
    return Object.fromEntries(NLS_SESSION_PARAMETER_ORDER.map(name => [name, this.get(name)]));
  }

  adopt(environment: Readonly<Record<string, string>>): void {
    for (const name of NLS_SESSION_PARAMETER_ORDER) this.effective.set(name, environment[name]);
  }

  dateTextLocale(): DateTextLocale {
    return { language: this.get('NLS_DATE_LANGUAGE'), decimal: this.numberLocale().decimal };
  }

  numberLocale(): NumberLocale {
    const [decimal, group] = [...this.get('NLS_NUMERIC_CHARACTERS')];
    return {
      decimal, group, currency: this.get('NLS_CURRENCY'), dualCurrency: this.get('NLS_DUAL_CURRENCY'),
      isoCurrency: ISO_CURRENCY_CODES[this.get('NLS_ISO_CURRENCY').toUpperCase()] ?? this.get('NLS_ISO_CURRENCY'),
    };
  }

  typedOverrides(): Map<string, string> {
    return new Map([...[...this.typed].map(([name, value]): [string, string] => [name.toLowerCase(), value]), ...this.sessionParameters]);
  }

  setSessionParameter(name: string, value: string): void {
    this.sessionParameters.set(name.toLowerCase(), value);
  }

  apply(name: NlsParameterName, raw: string): void {
    const value = VALIDATORS[name](raw);
    this.typed.set(name, raw);
    this.effective.set(name, value);
    if (name === 'NLS_LANGUAGE') this.setLanguageDefaults(value);
    if (name === 'NLS_TERRITORY') this.setTerritoryDefaults(value);
  }

  open(instanceParameter: (name: string) => string | undefined, client: ClientNls | undefined): void {
    if (client === undefined) {
      for (const name of NLS_SESSION_PARAMETER_ORDER) this.inherit(name, instanceParameter(name.toLowerCase()));
      return;
    }
    this.apply('NLS_LANGUAGE', client.language);
    this.apply('NLS_TERRITORY', client.territory);
    for (const [name, value] of Object.entries(client.overrides) as [NlsParameterName, string][]) this.effective.set(name, value);
    for (const name of NLS_SESSION_PARAMETER_ORDER) {
      if (!SENT_ONLY_WHEN_OVERRIDDEN.has(name) || client.overrides[name] !== undefined) this.typed.set(name, this.get(name));
    }
  }

  private inherit(name: NlsParameterName, raw: string | undefined): void {
    if (raw === undefined || raw === '') return;
    let value: string;
    try {
      value = VALIDATORS[name](raw);
    } catch {
      return;
    }
    this.effective.set(name, value);
    if (name === 'NLS_LANGUAGE') this.setLanguageDefaults(value);
    if (name === 'NLS_TERRITORY') this.setTerritoryDefaults(value);
  }

  private setLanguageDefaults(language: string): void {
    const [dateLanguage, sort] = LANGUAGES[language];
    this.effective.set('NLS_DATE_LANGUAGE', dateLanguage);
    this.effective.set('NLS_SORT', sort);
  }

  private setTerritoryDefaults(territory: string): void {
    const [currency, isoCurrency, dualCurrency, numeric, date, time, timestamp, timeTz, timestampTz, calendar] = TERRITORIES[territory];
    const derived: Record<string, string> = {
      NLS_CURRENCY: currency, NLS_ISO_CURRENCY: isoCurrency, NLS_DUAL_CURRENCY: dualCurrency, NLS_NUMERIC_CHARACTERS: numeric, NLS_DATE_FORMAT: date,
      NLS_TIME_FORMAT: time, NLS_TIMESTAMP_FORMAT: timestamp, NLS_TIME_TZ_FORMAT: timeTz, NLS_TIMESTAMP_TZ_FORMAT: timestampTz, NLS_CALENDAR: calendar,
    };
    for (const [key, value] of Object.entries(derived)) this.effective.set(key, value);
  }
}

export function nlsParameterString(text: string, allowed: readonly string[]): Map<string, string> {
  const found = new Map<string, string>();
  const pattern = /\s*([A-Za-z_]+)\s*=\s*(?:'([^']*)'|([^\s']+))/y;
  let position = 0;
  while (position < text.length) {
    pattern.lastIndex = position;
    const match = pattern.exec(text);
    const name = match?.[1].toUpperCase();
    if (match === null || name === undefined || !allowed.includes(name)) throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_12702), ORACLE_ERRORS.ORA_12702.replace(/^ORA-\d+: /, ''));
    found.set(name, match[2] ?? match[3]);
    position = pattern.lastIndex;
    while (text[position] === ' ') position++;
  }
  return found;
}

export function sortNameWith(parameterString: string): string {
  const sort = nlsParameterString(parameterString, ['NLS_SORT']).get('NLS_SORT');
  try { return sort === undefined ? 'BINARY' : sortName(sort); } catch { throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_12702), ORACLE_ERRORS.ORA_12702.replace(/^ORA-\d+: /, '')); }
}

const DATE_FUNCTION_PARAMETERS: readonly string[] = ['NLS_DATE_LANGUAGE', 'NLS_CALENDAR'];

export function dateLanguageWith(parameterString: string): string | undefined {
  const language = nlsParameterString(parameterString, DATE_FUNCTION_PARAMETERS).get('NLS_DATE_LANGUAGE');
  if (language === undefined) return undefined;
  try { return oneOf(language, Object.keys(LANGUAGES)); } catch { throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_12702), ORACLE_ERRORS.ORA_12702.replace(/^ORA-\d+: /, '')); }
}

const NUMBER_FUNCTION_PARAMETERS: readonly string[] = ['NLS_NUMERIC_CHARACTERS', 'NLS_CURRENCY', 'NLS_ISO_CURRENCY', 'NLS_DUAL_CURRENCY'];

export function numberLocaleWith(base: NumberLocale, parameterString: string): NumberLocale {
  const given = nlsParameterString(parameterString, NUMBER_FUNCTION_PARAMETERS);
  let locale = base;
  const numeric = given.get('NLS_NUMERIC_CHARACTERS');
  if (numeric !== undefined) {
    let checked: string;
    try { checked = numericCharacters(numeric); } catch { throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_12702), ORACLE_ERRORS.ORA_12702.replace(/^ORA-\d+: /, '')); }
    const [decimal, group] = [...checked];
    locale = { ...locale, decimal, group };
  }
  const currency = given.get('NLS_CURRENCY');
  if (currency !== undefined) locale = { ...locale, currency };
  const dual = given.get('NLS_DUAL_CURRENCY');
  if (dual !== undefined) locale = { ...locale, dualCurrency: dual };
  const iso = given.get('NLS_ISO_CURRENCY');
  if (iso !== undefined) {
    const territory = Object.keys(TERRITORIES).find(name => name === iso.toUpperCase());
    if (territory === undefined) throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_12702), ORACLE_ERRORS.ORA_12702.replace(/^ORA-\d+: /, ''));
    locale = { ...locale, isoCurrency: ISO_CURRENCY_CODES[territory] ?? territory };
  }
  return locale;
}
