import type { ColumnFormat } from './QueryResultRenderer';
import { formatNumberModel } from '../functions/numberFormatModel';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';

const tokenize = (text: string): string[] => text.match(/'[^']*'|"[^"]*"|\S+/g) ?? [];

const unquote = (text: string): string => text.replace(/^'(.*)'$/s, '$1').replace(/^"(.*)"$/s, '$1');

const ALPHANUMERIC_FORMAT = /^A(\d+)$/i;

const JULIAN_DATE_FORMAT = /^DATE$/i;

function isColumnFormat(format: string): boolean {
  if (ALPHANUMERIC_FORMAT.test(format) || JULIAN_DATE_FORMAT.test(format)) return true;
  if (format === '') return false;
  try {
    formatNumberModel(0, format);
    return true;
  } catch {
    return false;
  }
}

const WRAP_OPTIONS: Record<string, NonNullable<ColumnFormat['wrap']>> = { WRAPPED: 'WRAPPED', WRA: 'WRAPPED', WORD_WRAPPED: 'WORD_WRAPPED', WOR: 'WORD_WRAPPED', TRUNCATED: 'TRUNCATED', TRU: 'TRUNCATED' };

export function applyColumnOptions(fmt: ColumnFormat, optionText: string, headsep: string, lookup: (name: string) => ColumnFormat | undefined): string | null {
  const words = tokenize(optionText);
  for (let index = 0; index < words.length; index++) {
    const word = words[index].toUpperCase();
    const value = (): string | undefined => words[++index];
    if (word === 'FORMAT' || word === 'FOR') {
      const typed = value();
      const format = typed === undefined ? '' : unquote(typed);
      if (!isColumnFormat(format)) return oracleError(ORACLE_ERRORS.SP2_0246, format);
      fmt.format = format;
      const alpha = ALPHANUMERIC_FORMAT.exec(format);
      if (alpha !== null) fmt.width = parseInt(alpha[1], 10);
      else if (/^[$]?[09,.]+$/.test(format)) fmt.width = format.length + 1;
    } else if (word === 'HEADING' || word === 'HEA') {
      const heading = value();
      if (heading !== undefined) {
        const text = unquote(heading);
        fmt.heading = headsep === '' ? text : text.split(headsep).join('\n');
      }
    } else if (word === 'JUSTIFY' || word === 'JUS') {
      const side = value()?.toUpperCase();
      if (side === 'LEFT' || side === 'RIGHT' || side === 'CENTER') fmt.justify = side;
      else if (side === 'CENTRE') fmt.justify = 'CENTER';
    } else if (word === 'NULL') {
      const text = value();
      if (text !== undefined) fmt.nullText = unquote(text);
    } else if (word === 'NEW_VALUE') {
      const variable = value();
      if (variable !== undefined) { fmt.newValue = variable.toUpperCase(); fmt.newValueText = variable; }
    } else if (word === 'OLD_VALUE') {
      const variable = value();
      if (variable !== undefined) { fmt.oldValue = variable.toUpperCase(); fmt.oldValueText = variable; }
    } else if (word === 'NOPRINT' || word === 'NOP') fmt.noprint = true;
    else if (word === 'PRINT') fmt.noprint = false;
    else if (word in WRAP_OPTIONS) fmt.wrap = WRAP_OPTIONS[word];
    else if (word === 'LIKE') {
      const source = value();
      const model = source === undefined ? undefined : lookup(source);
      if (model === undefined) return oracleError(ORACLE_ERRORS.SP2_0046, (source ?? '').toLowerCase());
      const { name, typedName, off, ...inherited } = model;
      Object.assign(fmt, inherited);
    } else if (word === 'ON') fmt.off = false;
    else if (word === 'OFF') fmt.off = true;
  }
  return null;
}

export function columnListing(fmt: ColumnFormat, headsep: string): string[] {
  const lines = [`COLUMN\t ${fmt.typedName ?? fmt.name} ${fmt.off === true ? 'OFF' : 'ON'}`];
  if (fmt.heading !== undefined) {
    const separator = fmt.heading.includes('\n') ? headsep || '|' : '';
    lines.push(`HEADING  '${fmt.heading.split('\n').join(separator)}'${fmt.heading.includes('\n') ? ` headsep '${separator}'` : ''}`);
  }
  if (fmt.format !== undefined) lines.push(`FORMAT\t ${fmt.format}`);
  if (fmt.nullText !== undefined) lines.push(`NULL\t '${fmt.nullText}'`);
  if (fmt.oldValueText !== undefined) lines.push(`OLD_VALUE ${fmt.oldValueText}`);
  if (fmt.newValueText !== undefined) lines.push(`NEW_VALUE ${fmt.newValueText}`);
  const flags = [
    fmt.justify === undefined ? null : `JUSTIFY ${fmt.justify.toLowerCase()}`,
    fmt.noprint === undefined ? null : fmt.noprint ? 'NOPRINT' : 'PRINT',
    fmt.wrap === undefined ? null : fmt.wrap === 'WRAPPED' ? 'wrap' : fmt.wrap === 'WORD_WRAPPED' ? 'word_wrap' : 'truncate',
  ].filter((flag): flag is string => flag !== null);
  if (flags.length > 0) lines.push(`${flags.join(' ')} `);
  return lines;
}
