import { CHARACTER_SETS, TERRITORIES } from './NlsData';
import { validatedNlsValue, type NlsParameterName } from './NlsSettings';

export interface ClientNls {
  readonly language: string;
  readonly territory: string;
  readonly characterSet: string;
  readonly overrides: Readonly<Partial<Record<NlsParameterName, string>>>;
}

export type ClientNlsOutcome =
  | { readonly kind: 'unset' }
  | { readonly kind: 'set'; readonly nls: ClientNls }
  | { readonly kind: 'invalid-environment' }
  | { readonly kind: 'unsupported-character-set' }
  | { readonly kind: 'invalid-date-format' }
  | { readonly kind: 'invalid-time-format' };

export type EnvironmentLookup = (name: string) => string | undefined;

export const CLIENT_CHARACTER_SET_WITHOUT_NLS_LANG = 'US7ASCII';

const CLIENT_LANGUAGE_DEFAULTS: ReadonlyMap<string, readonly [territory: string, characterSet: string]> = new Map([
  ['ALBANIAN', ['ALBANIA', 'EE8ISO8859P2']],
  ['AMERICAN', ['AMERICA', 'US7ASCII']],
  ['AMHARIC', ['ETHIOPIA', 'AL32UTF8']],
  ['ARABIC', ['UNITED ARAB EMIRATES', 'AR8ISO8859P6']],
  ['ARMENIAN', ['ARMENIA', 'AL32UTF8']],
  ['ASSAMESE', ['INDIA', 'AL32UTF8']],
  ['AZERBAIJANI', ['AZERBAIJAN', 'AZ8ISO8859P9E']],
  ['BANGLA', ['INDIA', 'AL32UTF8']],
  ['BASQUE', ['SPAIN', 'AL32UTF8']],
  ['BELARUSIAN', ['BELARUS', 'CL8ISO8859P5']],
  ['BENGALI', ['BANGLADESH', 'BN8BSCII']],
  ['BRAZILIAN PORTUGUESE', ['BRAZIL', 'WE8ISO8859P1']],
  ['BULGARIAN', ['BULGARIA', 'CL8ISO8859P5']],
  ['CANADIAN FRENCH', ['CANADA', 'WE8ISO8859P1']],
  ['CATALAN', ['CATALONIA', 'WE8ISO8859P1']],
  ['CROATIAN', ['CROATIA', 'EE8ISO8859P2']],
  ['CYRILLIC KAZAKH', ['KAZAKHSTAN', 'AL32UTF8']],
  ['CYRILLIC SERBIAN', ['SERBIA', 'CL8ISO8859P5']],
  ['CYRILLIC UZBEK', ['UZBEKISTAN', 'AL32UTF8']],
  ['CZECH', ['CZECH REPUBLIC', 'EE8ISO8859P2']],
  ['DANISH', ['DENMARK', 'WE8ISO8859P1']],
  ['DARI', ['AFGHANISTAN', 'AL32UTF8']],
  ['DIVEHI', ['MALDIVES', 'AL32UTF8']],
  ['DUTCH', ['THE NETHERLANDS', 'WE8ISO8859P1']],
  ['EGYPTIAN', ['EGYPT', 'AR8ISO8859P6']],
  ['ENGLISH', ['UNITED KINGDOM', 'WE8ISO8859P1']],
  ['ESTONIAN', ['ESTONIA', 'NEE8ISO8859P4']],
  ['FINNISH', ['FINLAND', 'WE8ISO8859P1']],
  ['FRENCH', ['FRANCE', 'WE8ISO8859P1']],
  ['GERMAN', ['GERMANY', 'WE8ISO8859P1']],
  ['GERMAN DIN', ['GERMANY', 'WE8ISO8859P1']],
  ['GREEK', ['GREECE', 'EL8ISO8859P7']],
  ['GUJARATI', ['INDIA', 'AL32UTF8']],
  ['HEBREW', ['ISRAEL', 'IW8ISO8859P8']],
  ['HINDI', ['INDIA', 'AL32UTF8']],
  ['HUNGARIAN', ['HUNGARY', 'EE8ISO8859P2']],
  ['ICELANDIC', ['ICELAND', 'WE8ISO8859P1']],
  ['INDONESIAN', ['INDONESIA', 'WE8ISO8859P1']],
  ['IRISH', ['IRELAND', 'CEL8ISO8859P14']],
  ['ITALIAN', ['ITALY', 'WE8ISO8859P1']],
  ['JAPANESE', ['JAPAN', 'JA16EUC']],
  ['KANNADA', ['INDIA', 'AL32UTF8']],
  ['KHMER', ['CAMBODIA', 'AL32UTF8']],
  ['KOREAN', ['KOREA', 'KO16KSC5601']],
  ['LAO', ['LAOS', 'AL32UTF8']],
  ['LATIN AMERICAN SPANISH', ['AMERICA', 'WE8ISO8859P1']],
  ['LATIN BOSNIAN', ['BOSNIA AND HERZEGOVINA', 'AL32UTF8']],
  ['LATIN SERBIAN', ['SERBIA', 'EE8ISO8859P2']],
  ['LATIN UZBEK', ['UZBEKISTAN', 'AL32UTF8']],
  ['LATVIAN', ['LATVIA', 'NEE8ISO8859P4']],
  ['LITHUANIAN', ['LITHUANIA', 'NEE8ISO8859P4']],
  ['MACEDONIAN', ['FYR MACEDONIA', 'CL8ISO8859P5']],
  ['MALAY', ['MALAYSIA', 'WE8ISO8859P1']],
  ['MALAYALAM', ['INDIA', 'AL32UTF8']],
  ['MALTESE', ['MALTA', 'AL32UTF8']],
  ['MARATHI', ['INDIA', 'AL32UTF8']],
  ['MEXICAN SPANISH', ['MEXICO', 'WE8ISO8859P1']],
  ['NEPALI', ['NEPAL', 'AL32UTF8']],
  ['NORWEGIAN', ['NORWAY', 'WE8ISO8859P1']],
  ['ORIYA', ['INDIA', 'AL32UTF8']],
  ['PERSIAN', ['IRAN', 'AL32UTF8']],
  ['POLISH', ['POLAND', 'EE8ISO8859P2']],
  ['PORTUGUESE', ['PORTUGAL', 'WE8ISO8859P1']],
  ['PUNJABI', ['INDIA', 'AL32UTF8']],
  ['ROMANIAN', ['ROMANIA', 'EE8ISO8859P2']],
  ['RUSSIAN', ['RUSSIA', 'CL8ISO8859P5']],
  ['SIMPLIFIED CHINESE', ['CHINA', 'ZHS16CGB231280']],
  ['SINHALA', ['SRI LANKA', 'AL32UTF8']],
  ['SLOVAK', ['SLOVAKIA', 'EE8ISO8859P2']],
  ['SLOVENIAN', ['SLOVENIA', 'EE8ISO8859P2']],
  ['SPANISH', ['SPAIN', 'WE8ISO8859P1']],
  ['SWAHILI', ['KENYA', 'AL32UTF8']],
  ['SWEDISH', ['SWEDEN', 'WE8ISO8859P1']],
  ['TAMIL', ['INDIA', 'AL32UTF8']],
  ['TELUGU', ['INDIA', 'AL32UTF8']],
  ['THAI', ['THAILAND', 'TH8TISASCII']],
  ['TRADITIONAL CHINESE', ['TAIWAN', 'ZHT32EUC']],
  ['TURKISH', ['TURKEY', 'WE8ISO8859P9']],
  ['TURKMEN', ['TURKMENISTAN', 'AL32UTF8']],
  ['UKRAINIAN', ['UKRAINE', 'CL8ISO8859P5']],
  ['URDU', ['PAKISTAN', 'AL32UTF8']],
  ['VIETNAMESE', ['VIETNAM', 'VN8MSWIN1258']],
]);

const UNLOADABLE_TERRITORIES: ReadonlySet<string> = new Set(['GEORGIA', 'KYRGYZSTAN', 'MYANMAR']);

const CHARACTER_SETS_REFUSED_AT_STARTUP: ReadonlySet<string> = new Set([
  'AL16UTF16', 'AR8EBCDICX', 'AR8EBCDIC420S', 'AR8XBASIC', 'BLT8EBCDIC1112', 'BLT8EBCDIC1112S', 'CE8BS2000', 'CL8BS2000', 'CL8EBCDIC1025',
  'CL8EBCDIC1025C', 'CL8EBCDIC1025R', 'CL8EBCDIC1025S', 'CL8EBCDIC1025X', 'CL8EBCDIC1158', 'CL8EBCDIC1158R', 'DK8BS2000', 'DK8EBCDIC1142',
  'DK8EBCDIC277', 'D8BS2000', 'D8EBCDIC1141', 'D8EBCDIC273', 'EE8BS2000', 'EE8EBCDIC870', 'EE8EBCDIC870C', 'EE8EBCDIC870S', 'EL8EBCDIC423R',
  'EL8EBCDIC875R', 'EL8GCOS7', 'E8BS2000', 'F8BS2000', 'F8EBCDIC1147', 'F8EBCDIC297', 'I8EBCDIC1144', 'I8EBCDIC280', 'JA16DBCS', 'JA16DBCSFIXED',
  'JA16EBCDIC930', 'JA16EUCFIXED', 'JA16SJISFIXED', 'KO16DBCS', 'KO16DBCSFIXED', 'KO16KSC5601FIXED', 'S8BS2000', 'S8EBCDIC1143', 'S8EBCDIC278',
  'TH8TISEBCDIC', 'TH8TISEBCDICS', 'TR8EBCDIC1026', 'TR8EBCDIC1026S', 'US8BS2000', 'US8ICL', 'UTFE', 'WE8BS2000', 'WE8BS2000E', 'WE8BS2000L5',
  'WE8EBCDIC1047', 'WE8EBCDIC1047E', 'WE8EBCDIC1140', 'WE8EBCDIC1140C', 'WE8EBCDIC1145', 'WE8EBCDIC1146', 'WE8EBCDIC1148', 'WE8EBCDIC1148C',
  'WE8EBCDIC284', 'WE8EBCDIC285', 'WE8EBCDIC37', 'WE8EBCDIC37C', 'WE8EBCDIC500', 'WE8EBCDIC500C', 'WE8EBCDIC871', 'WE8EBCDIC924', 'WE8GCOS7',
  'WE8ICL', 'ZHS16CGB231280FIXED', 'ZHS16DBCS', 'ZHS16DBCSFIXED', 'ZHS16GBKFIXED', 'ZHT16BIG5FIXED', 'ZHT16DBCS', 'ZHT16DBCSFIXED', 'ZHT32EUCFIXED',
  'ZHT32TRISFIXED'
]);

const KNOWN_CHARACTER_SETS: ReadonlySet<string> = new Set(CHARACTER_SETS);

const KEYWORD_OVERRIDES: readonly NlsParameterName[] = ['NLS_ISO_CURRENCY', 'NLS_CALENDAR', 'NLS_DATE_LANGUAGE', 'NLS_SORT', 'NLS_COMP', 'NLS_LENGTH_SEMANTICS'];
const TIME_FORMAT_OVERRIDES: readonly NlsParameterName[] = ['NLS_TIME_FORMAT', 'NLS_TIMESTAMP_FORMAT', 'NLS_TIME_TZ_FORMAT', 'NLS_TIMESTAMP_TZ_FORMAT'];
const CURRENCY_OVERRIDES: readonly NlsParameterName[] = ['NLS_CURRENCY', 'NLS_DUAL_CURRENCY'];
const CURRENCY_SYMBOL_LENGTH = 10;

function isLoadableCharacterSet(name: string): boolean {
  return KNOWN_CHARACTER_SETS.has(name) && !name.startsWith('IBM');
}

function acceptsDateFormat(name: NlsParameterName, value: string): boolean {
  try {
    validatedNlsValue(name, value);
    return true;
  } catch {
    return false;
  }
}

function parseNlsLang(raw: string): { language: string; territory: string; characterSet: string } {
  const text = raw.trim().toUpperCase();
  const dot = text.indexOf('.');
  const head = dot < 0 ? text : text.slice(0, dot);
  const underscore = head.indexOf('_');
  return {
    language: underscore < 0 ? head : head.slice(0, underscore),
    territory: underscore < 0 ? '' : head.slice(underscore + 1),
    characterSet: dot < 0 ? '' : text.slice(dot + 1),
  };
}

function overridesFrom(environment: EnvironmentLookup): Partial<Record<NlsParameterName, string>> | null {
  const overrides: Partial<Record<NlsParameterName, string>> = {};
  const present = (name: NlsParameterName): string | undefined => {
    const value = environment(name);
    return value === undefined || value === '' ? undefined : value;
  };
  for (const name of CURRENCY_OVERRIDES) {
    const value = present(name);
    if (value !== undefined) overrides[name] = [...value].slice(0, CURRENCY_SYMBOL_LENGTH).join('');
  }
  const numeric = present('NLS_NUMERIC_CHARACTERS');
  if (numeric !== undefined) overrides.NLS_NUMERIC_CHARACTERS = numeric;
  for (const name of KEYWORD_OVERRIDES) {
    const value = present(name);
    if (value === undefined) continue;
    try {
      overrides[name] = validatedNlsValue(name, value);
    } catch {
      continue;
    }
  }
  const dateFormat = present('NLS_DATE_FORMAT');
  if (dateFormat !== undefined) overrides.NLS_DATE_FORMAT = dateFormat;
  for (const name of TIME_FORMAT_OVERRIDES) {
    const value = present(name);
    if (value === undefined) continue;
    if (!acceptsDateFormat(name, value)) return null;
    overrides[name] = value;
  }
  return overrides;
}

export function clientNlsOf(environment: EnvironmentLookup): ClientNlsOutcome {
  const raw = environment('NLS_LANG');
  const dateFormat = environment('NLS_DATE_FORMAT');
  const parsed = raw === undefined || raw === '' ? null : parseNlsLang(raw);
  if (parsed !== null && CHARACTER_SETS_REFUSED_AT_STARTUP.has(parsed.characterSet)) return { kind: 'unsupported-character-set' };
  if (dateFormat !== undefined && dateFormat !== '' && !acceptsDateFormat('NLS_DATE_FORMAT', dateFormat)) return { kind: 'invalid-date-format' };
  if (parsed === null) return { kind: 'unset' };
  const language = parsed.language === '' ? 'AMERICAN' : parsed.language;
  const defaults = CLIENT_LANGUAGE_DEFAULTS.get(language);
  if (defaults === undefined) return { kind: 'invalid-environment' };
  const territory = parsed.territory === '' ? defaults[0] : parsed.territory;
  const characterSet = parsed.characterSet === '' ? defaults[1] : parsed.characterSet;
  if (!(territory in TERRITORIES) || UNLOADABLE_TERRITORIES.has(territory) || !isLoadableCharacterSet(characterSet)) return { kind: 'invalid-environment' };
  const overrides = overridesFrom(environment);
  if (overrides === null) return { kind: 'invalid-time-format' };
  return { kind: 'set', nls: { language, territory, characterSet, overrides } };
}
