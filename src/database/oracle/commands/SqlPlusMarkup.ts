import { ORACLE_ERRORS, oracleError } from '../OracleConfig';

export interface CsvMarkup {
  readonly enabled: boolean;
  readonly delimiter: string;
  readonly quote: boolean;
}

export const CSV_MARKUP_OFF: CsvMarkup = { enabled: false, delimiter: ',', quote: true };

export type MarkupParse = { readonly ok: true; readonly csv: CsvMarkup } | { readonly ok: false; readonly lines: readonly string[]; readonly missing: boolean };

const MARKUP_USAGE: readonly string[] = [
  'Usage: SET MARKUP [HTML htlm_options|CSV csv_options]',
  "See SQL*Plus User's Guide for detailed HTML and CSV options.",
];

export const LAUNCH_MARKUP_USAGE: readonly string[] = [
  'Usage: [-M[ARKUP] "[HTML html_options|CSV csv_options]',
  "  See SQL*Plus User's Guide for detailed HTML and CSV options.",
  '"',
];

const refused = (...lines: string[]): MarkupParse => ({ ok: false, lines, missing: false });
const missing = (option: string): MarkupParse => ({ ok: false, lines: [oracleError(ORACLE_ERRORS.SP2_0281, option), ...MARKUP_USAGE], missing: true });
const withoutQuotes = (word: string): string => word.replace(/^(['"])(.+)\1$/, '$2');

function csvOptions(words: readonly string[], current: CsvMarkup): MarkupParse {
  const [state, ...options] = words;
  if (state === undefined) return missing('csv');
  if (state.toUpperCase() !== 'ON' && state.toUpperCase() !== 'OFF') return refused(ORACLE_ERRORS.SP2_0306);
  let csv: CsvMarkup = state.toUpperCase() === 'ON' ? { ...current, enabled: true } : CSV_MARKUP_OFF;
  for (let at = 0; at < options.length; at += 2) {
    const value = options[at + 1];
    if (value === undefined) return refused(ORACLE_ERRORS.SP2_0306);
    const setting = value.toUpperCase();
    if (options[at].toUpperCase() === 'DELIMITER') {
      const delimiter = withoutQuotes(value);
      if (delimiter.length !== 1) return refused(ORACLE_ERRORS.SP2_1660);
      csv = { ...csv, delimiter };
    } else if (options[at].toUpperCase() === 'QUOTE' && (setting === 'ON' || setting === 'OFF')) {
      csv = { ...csv, quote: setting === 'ON' };
    } else return refused(ORACLE_ERRORS.SP2_0306);
  }
  return { ok: true, csv };
}

export function parseMarkup(value: string, current: CsvMarkup): MarkupParse {
  const [language, ...options] = value.trim().split(/\s+/).filter((word) => word !== '');
  if (language === undefined) return missing('markup');
  if (language.toUpperCase() === 'CSV') return csvOptions(options, current);
  if (language.toUpperCase() === 'HTML') return options.length === 1 && options[0].toUpperCase() === 'OFF' ? { ok: true, csv: current } : refused(ORACLE_ERRORS.SP2_0306);
  return options.length === 0 ? refused(oracleError(ORACLE_ERRORS.SP2_0158, 'SET', language)) : refused(...MARKUP_USAGE);
}

export function describeCsvMarkup({ enabled, delimiter, quote }: CsvMarkup): string {
  return `markup CSV ${enabled ? 'ON' : 'OFF'} DELIMITER ${delimiter} QUOTE ${quote ? 'ON' : 'OFF'}`;
}

export function csvText(text: string, { quote }: CsvMarkup): string {
  return quote ? `"${text.replace(/"/g, '""')}"` : text;
}

export function csvHeading(text: string, { quote }: CsvMarkup): string {
  return quote ? `"${text}"` : text;
}

const MARKUP_FLAG = /^-M(?:A(?:R(?:K(?:U(?:P)?)?)?)?)?$/i;

export interface LaunchMarkup {
  readonly args: readonly string[];
  readonly csv: CsvMarkup | null;
  readonly refusal: readonly string[] | null;
}

export function launchMarkup(args: readonly string[]): LaunchMarkup {
  const at = args.findIndex((arg) => MARKUP_FLAG.test(arg));
  if (at === -1) return { args, csv: null, refusal: null };
  const typed = args[at + 1];
  if (typed === undefined) return { args, csv: null, refusal: [] };
  const parsed = parseMarkup(typed, CSV_MARKUP_OFF);
  const rest = [...args.slice(0, at), ...args.slice(at + 2)];
  if ('csv' in parsed) return { args: rest, csv: parsed.csv, refusal: null };
  if (parsed.missing) return { args: rest, csv: null, refusal: [parsed.lines[0], ...LAUNCH_MARKUP_USAGE] };
  const unknown = /^(?:csv|html)\b/i.test(typed.trim()) ? parsed.lines : [oracleError(ORACLE_ERRORS.SP2_0158, '-MARKUP', typed)];
  return { args: rest, csv: null, refusal: [...unknown] };
}
