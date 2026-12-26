import { KUP_ERRORS, oracleError } from '../OracleConfig';
import { cartridgeFailure } from './CartridgeFailure';

const PREFIX = 'com.oracle.bigdata.';
const ROW_FORMAT = `${PREFIX}csv.rowformat.`;
const ASSIGNMENT = /^\s*([^\s=:]+)(\s*)([=:]?)\s*(.*)$/;
const VALUE = /^(?:"[^"]*"|'[^']*'|\S+)/;

export interface BigDataParameters {
  readonly format: string;
  readonly terminator: string;
  readonly quote: string | null;
  readonly nullText: string | null;
  readonly skippedLines: number;
}

function refuse(template: string, ...values: readonly string[]): never {
  throw cartridgeFailure('ODCIEXTTABLEOPEN', oracleError(template, ...values));
}

const unquoted = (written: string): string => written.replace(/^(["'])(.*)\1$/, '$2').replace(/\\(.)/g, '$1');

function assignments(source: string): ReadonlyMap<string, string> {
  const written = new Map<string, string>();
  for (const line of source.split('\n')) {
    const parts = ASSIGNMENT.exec(line);
    if (parts === null) continue;
    const [, name, gap, separator, rest] = parts;
    if (separator === '') {
      const offset = line.indexOf(name) + name.length + gap.length;
      if (rest !== '') refuse(KUP_ERRORS.MISSING_SEPARATOR, String(offset), line.slice(0, offset));
      continue;
    }
    if (rest === '') refuse(KUP_ERRORS.MISSING_VALUE, String(line.length), line);
    written.set(name.toLowerCase(), VALUE.exec(rest)![0]);
  }
  return written;
}

export function bigDataParameters(source: string): BigDataParameters {
  const written = assignments(source);
  const character = (...names: readonly string[]): string | null => {
    const name = names.map(suffix => `${ROW_FORMAT}${suffix}`).find(candidate => written.has(candidate));
    if (name === undefined) return null;
    const value = written.get(name)!;
    return unquoted(value).length === 1 ? unquoted(value) : refuse(KUP_ERRORS.INVALID_VALUE, value, name);
  };
  const nullText = written.get(`${ROW_FORMAT}nulldefinedas`);
  const format = unquoted(written.get(`${PREFIX}fileformat`) ?? 'textfile').toLowerCase();
  return {
    format,
    terminator: character('fields.terminator', 'separatorcharacter') ?? ',',
    quote: character('quotecharacter') ?? (format === 'csv' ? '"' : null),
    nullText: nullText === undefined ? null : unquoted(nullText),
    skippedLines: Number(unquoted(written.get(`${PREFIX}csv.skip.header`) ?? '0')) || 0,
  };
}
