import type { ColumnFormat } from './QueryResultRenderer';
import { formatNumberModel } from '../functions/numberFormatModel';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';

const tokenize = (text: string): string[] => text.match(/'[^']*'|"[^"]*"|\S+/g) ?? [];

const unquote = (text: string): string => text.replace(/^'(.*)'$/s, '$1').replace(/^"(.*)"$/s, '$1');

const ALPHANUMERIC_FORMAT = /^A(\d+)$/i;

export function alphanumericFormatWidth(format: string): number | null {
  const alpha = ALPHANUMERIC_FORMAT.exec(format);
  return alpha === null ? null : parseInt(alpha[1], 10);
}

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

const WRAP_OPTIONS: Record<string, NonNullable<ColumnFormat['wrap']>> = { WRAPPED: 'WRAPPED', WORD_WRAPPED: 'WORD_WRAPPED', TRUNCATED: 'TRUNCATED' };

const COLUMN_OPTIONS: ReadonlyArray<readonly [string, number]> = [
  ['ALIAS', 3], ['CLEAR', 3], ['ENTMAP', 4], ['FOLD_AFTER', 6], ['FOLD_BEFORE', 6], ['FORMAT', 3], ['HEADING', 3], ['JUSTIFY', 3],
  ['LIKE', 4], ['NEWLINE', 4], ['NEW_VALUE', 5], ['NOPRINT', 5], ['NULL', 3], ['OFF', 3], ['OLD_VALUE', 5], ['ON', 2], ['PRINT', 3],
  ['TRUNCATED', 3], ['WORD_WRAPPED', 3], ['WRAPPED', 3],
];

const JUSTIFICATIONS: ReadonlyArray<readonly [string, NonNullable<ColumnFormat['justify']>]> = [
  ['LEFT', 'LEFT'], ['CENTER', 'CENTER'], ['CENTRE', 'CENTER'], ['RIGHT', 'RIGHT'],
];

const FOLD_COUNT = /^[+-]?\d+$/;

const abbreviates = (typed: string, word: string, shortest: number): boolean => typed.length >= shortest && word.startsWith(typed);

const optionNamed = (typed: string): string | undefined => COLUMN_OPTIONS.find(([word, shortest]) => abbreviates(typed, word, shortest))?.[0];

export function findColumnFormat(formats: ReadonlyMap<string, ColumnFormat>, name: string): ColumnFormat | undefined {
  const upper = name.toUpperCase();
  return formats.get(upper) ?? [...formats.values()].reverse().find(fmt => fmt.alias?.toUpperCase() === upper);
}

export type ColumnOptionsOutcome =
  | { readonly kind: 'applied'; readonly format: ColumnFormat; readonly warnings: readonly string[] }
  | { readonly kind: 'cleared' }
  | { readonly kind: 'refused'; readonly error: string };

export function parseColumnOptions(current: ColumnFormat, optionText: string, headsep: string, lookup: (name: string) => ColumnFormat | undefined): ColumnOptionsOutcome {
  const words = tokenize(optionText);
  const explicit: Partial<ColumnFormat> = {};
  const warnings: string[] = [];
  let model: ColumnFormat | undefined;
  let cleared = false;
  for (let index = 0; index < words.length; index++) {
    const typed = words[index];
    const option = optionNamed(typed.toUpperCase());
    const value = (): string | undefined => words[++index];
    const required = (): string | null => {
      const next = value();
      return next === undefined ? null : unquote(next);
    };
    switch (option) {
      case 'ALIAS': {
        const alias = required();
        if (alias === null) return { kind: 'refused', error: ORACLE_ERRORS.SP2_0311 };
        explicit.alias = alias;
        break;
      }
      case 'CLEAR': cleared = true; break;
      case 'ENTMAP': {
        const next = words[index + 1];
        if (next === undefined) break;
        if (!/^(?:ON|OFF)$/i.test(next)) return { kind: 'refused', error: oracleError(ORACLE_ERRORS.SP2_0158, 'ENTMAP', next) };
        explicit.entmap = next.toUpperCase() === 'ON';
        index++;
        break;
      }
      case 'FOLD_AFTER':
      case 'FOLD_BEFORE':
      case 'NEWLINE':
        if (option === 'FOLD_AFTER') explicit.foldAfter = true;
        else explicit.foldBefore = true;
        if (FOLD_COUNT.test(words[index + 1] ?? '')) index++;
        break;
      case 'FORMAT': {
        const format = required();
        if (format === null) return { kind: 'refused', error: ORACLE_ERRORS.SP2_0311 };
        if (!isColumnFormat(format)) return { kind: 'refused', error: oracleError(ORACLE_ERRORS.SP2_0246, format) };
        explicit.format = format;
        explicit.width = alphanumericFormatWidth(format) ?? (/^[$]?[09,.]+$/.test(format) ? format.length + 1 : undefined);
        break;
      }
      case 'HEADING': {
        const heading = required();
        if (heading === null) return { kind: 'refused', error: ORACLE_ERRORS.SP2_0311 };
        explicit.heading = headsep === '' ? heading : heading.split(headsep).join('\n');
        break;
      }
      case 'JUSTIFY': {
        const side = value() ?? '';
        const justification = JUSTIFICATIONS.find(([word]) => abbreviates(side.toUpperCase(), word, 1))?.[1];
        if (justification === undefined) return { kind: 'refused', error: oracleError(ORACLE_ERRORS.SP2_0158, 'COLUMN JUSTIFY', side) };
        explicit.justify = justification;
        break;
      }
      case 'LIKE': {
        const source = required();
        if (source === null) return { kind: 'refused', error: ORACLE_ERRORS.SP2_0311 };
        model = lookup(source);
        if (model === undefined) return { kind: 'refused', error: oracleError(ORACLE_ERRORS.SP2_0052, source) };
        break;
      }
      case 'NEW_VALUE':
      case 'OLD_VALUE': {
        const variable = value();
        if (variable === undefined) { warnings.push(ORACLE_ERRORS.SP2_0317); break; }
        if (option === 'NEW_VALUE') { explicit.newValue = variable.toUpperCase(); explicit.newValueText = variable; }
        else { explicit.oldValue = variable.toUpperCase(); explicit.oldValueText = variable; }
        break;
      }
      case 'NOPRINT': explicit.noprint = true; break;
      case 'PRINT': explicit.noprint = false; break;
      case 'NULL': {
        const text = required();
        if (text === null) return { kind: 'refused', error: ORACLE_ERRORS.SP2_0311 };
        explicit.nullText = text;
        break;
      }
      case 'ON': explicit.off = false; break;
      case 'OFF': explicit.off = true; break;
      case 'TRUNCATED':
      case 'WORD_WRAPPED':
      case 'WRAPPED':
        explicit.wrap = WRAP_OPTIONS[option];
        break;
      default:
        return { kind: 'refused', error: oracleError(ORACLE_ERRORS.SP2_0158, 'COLUMN', typed) };
    }
  }
  if (cleared) return { kind: 'cleared' };
  const inherited = model === undefined ? {} : (({ name, typedName, off, ...attributes }) => attributes)(model);
  return { kind: 'applied', format: { ...current, ...inherited, ...explicit }, warnings };
}

export function columnListing(fmt: ColumnFormat, headsep: string): string[] {
  const lines = [`COLUMN\t ${fmt.typedName ?? fmt.name} ${fmt.off === true ? 'OFF' : 'ON'}`];
  if (fmt.entmap !== undefined) lines.push(`ENTMAP\t ${fmt.entmap ? 'ON' : 'OFF'}`);
  if (fmt.alias !== undefined) lines.push(`ALIAS\t ${fmt.alias}`);
  if (fmt.heading !== undefined) {
    const separator = fmt.heading.includes('\n') ? headsep || '|' : '';
    lines.push(`HEADING  '${fmt.heading.split('\n').join(separator)}'${fmt.heading.includes('\n') ? ` headsep '${separator}'` : ''}`);
  }
  if (fmt.format !== undefined) lines.push(`FORMAT\t ${fmt.format}`);
  if (fmt.nullText !== undefined) lines.push(`NULL\t '${fmt.nullText}'`);
  if (fmt.oldValueText !== undefined) lines.push(`OLD_VALUE ${fmt.oldValueText}`);
  if (fmt.newValueText !== undefined) lines.push(`NEW_VALUE ${fmt.newValueText}`);
  const flags = [
    fmt.foldBefore === true ? 'FOLD_BEFORE 1' : null,
    fmt.foldAfter === true ? 'FOLD_AFTER 1' : null,
    fmt.justify === undefined ? null : `JUSTIFY ${fmt.justify.toLowerCase()}`,
    fmt.wrap === undefined ? null : fmt.wrap === 'WRAPPED' ? 'wrap' : fmt.wrap === 'WORD_WRAPPED' ? 'word_wrap' : 'truncate',
    fmt.noprint === undefined ? null : fmt.noprint ? 'NOPRINT' : 'PRINT',
  ].filter((flag): flag is string => flag !== null);
  if (flags.length > 0) lines.push(`${flags.join(' ')} `);
  return lines;
}

export const SHOW_PARAMETER_COLUMNS = { name: 'NAME_COL_PLUS_SHOW_PARAM', value: 'VALUE_COL_PLUS_SHOW_PARAM' } as const;
export const SHOW_SPPARAMETER_COLUMNS = { sid: 'SID_COL_PLUS_SHOW_SPPARAM', name: 'NAME_COL_PLUS_SHOW_SPPARAM', value: 'VALUE_COL_PLUS_SHOW_SPPARAM' } as const;
export const SHOW_ERRORS_COLUMNS = { place: 'LINE/COL', error: 'ERROR' } as const;
export const SHOW_SGA_COLUMNS = { name: 'NAME_COL_PLUS_SHOW_SGA', units: 'UNITS_COL_PLUS_SHOW_SGA' } as const;
export const SHOW_RECYCLEBIN_COLUMNS = {
  originalName: 'ORIGNAME_PLUS_SHOW_RECYC', objectName: 'OBJECTNAME_PLUS_SHOW_RECYC', objectType: 'OBJTYPE_PLUS_SHOW_RECYC', dropTime: 'DROPTIME_PLUS_SHOW_RECYC',
} as const;
export const SHOW_EDITION_COLUMN = 'NAME_COL_PLUS_SHOW_EDITION';
export const SHOW_CON_NAME_COLUMN = 'NAME_COL_PLUS_PDB_CONTAINER';
export const SHOW_CON_ID_COLUMN = 'NAME_COL_PLUS_PDB_CONTAINERID';
export const SHOW_PDBS_COLUMNS = {
  conId: 'NAME_COL_PLUS_PDB_CON_ID', name: 'NAME_COL_PLUS_PDB_NAME', openMode: 'NAME_COL_PLUS_PDB_OPEN_MODE', restricted: 'NAME_COL_PLUS_PDB_RESTRICTED',
} as const;

const BUILT_IN_COLUMNS: ReadonlyArray<readonly [string, string]> = [
  ['ROWLABEL', 'FORMAT A15'],
  [SHOW_ERRORS_COLUMNS.place, 'FORMAT A8'],
  [SHOW_ERRORS_COLUMNS.error, 'FORMAT A65 WORD_WRAPPED'],
  [SHOW_SGA_COLUMNS.name.toLowerCase(), 'FORMAT a24'],
  [SHOW_SGA_COLUMNS.units.toLowerCase(), 'FORMAT a15'],
  [SHOW_PARAMETER_COLUMNS.name.toLowerCase(), "FORMAT a36 HEADING 'NAME'"],
  [SHOW_PARAMETER_COLUMNS.value.toLowerCase(), "FORMAT a30 HEADING 'VALUE'"],
  [SHOW_SPPARAMETER_COLUMNS.name, "FORMAT a29 HEADING 'NAME' WORD_WRAPPED"],
  [SHOW_SPPARAMETER_COLUMNS.value, "FORMAT a28 HEADING 'VALUE' WORD_WRAPPED"],
  [SHOW_SPPARAMETER_COLUMNS.sid, "FORMAT a8 HEADING 'SID' WORD_WRAPPED"],
  [SHOW_RECYCLEBIN_COLUMNS.originalName.toLowerCase(), "FORMAT a16 HEADING 'ORIGINAL NAME'"],
  [SHOW_RECYCLEBIN_COLUMNS.objectName.toLowerCase(), "FORMAT a30 HEADING 'RECYCLEBIN NAME'"],
  [SHOW_RECYCLEBIN_COLUMNS.objectType.toLowerCase(), "FORMAT a12 HEADING 'OBJECT TYPE'"],
  [SHOW_RECYCLEBIN_COLUMNS.dropTime.toLowerCase(), "FORMAT a19 HEADING 'DROP TIME'"],
  ['id_plus_exp', "FORMAT 990 HEADING 'i'"],
  ['parent_id_plus_exp', "FORMAT 990 HEADING 'p'"],
  ['plan_plus_exp', 'FORMAT a60'],
  ['object_node_plus_exp', 'FORMAT a8'],
  ['other_tag_plus_exp', 'FORMAT a29'],
  ['other_plus_exp', 'FORMAT a44'],
  ['result_plus_xquery', "HEADING 'Result Sequence'"],
  [SHOW_EDITION_COLUMN, "FORMAT a30 HEADING 'EDITION' WORD_WRAPPED"],
  [SHOW_CON_NAME_COLUMN, "FORMAT a30 HEADING 'CON_NAME' WORD_WRAPPED"],
  [SHOW_CON_ID_COLUMN, "FORMAT a30 HEADING 'CON_ID' WORD_WRAPPED"],
  [SHOW_PDBS_COLUMNS.conId, "HEADING 'CON_ID'"],
  [SHOW_PDBS_COLUMNS.name, "FORMAT A30 HEADING 'CON_NAME' WORD_WRAPPED"],
  [SHOW_PDBS_COLUMNS.openMode, "FORMAT A10 HEADING 'OPEN MODE'"],
  [SHOW_PDBS_COLUMNS.restricted, "FORMAT A10 HEADING 'RESTRICTED'"],
  ['NAME_COL_PDB_APP_ROOT', "FORMAT A4 HEADING 'APP|ROOT' WORD_WRAPPED"],
  ['NAME_COL_PDB_APP_PDB', "FORMAT A3 HEADING 'APP|PDB' WORD_WRAPPED"],
  ['NAME_COL_PDB_APP_SEED', "FORMAT A4 HEADING 'APP|SEED' WORD_WRAPPED"],
  ['NAME_COL_PDB_PROXY_PDB', "FORMAT A3 HEADING 'PXY|PDB' WORD_WRAPPED"],
  ['NAME_COL_PDBD_NAME', "FORMAT A28 HEADING 'CON_NAME' WORD_WRAPPED"],
  ['NAME_COL_PDBD_CON_ID', "FORMAT 9999 HEADING 'CONID'"],
  ['NAME_COL_PDB_APP_ROOT_CLONE', "FORMAT A5 HEADING 'APP|ROOT|CLONE' WORD_WRAPPED"],
  ['NAME_COL_PDBD_RESTRICTED', "FORMAT A4 HEADING 'REST'"],
  ['NAME_COL_PDB_APP_ROOT_CON_ID', "FORMAT 9999 HEADING 'APP|ROOT|CONID'"],
];

export function builtInColumnFormats(): Map<string, ColumnFormat> {
  const formats = new Map<string, ColumnFormat>();
  for (const [typedName, options] of BUILT_IN_COLUMNS) {
    const outcome = parseColumnOptions({ name: typedName.toUpperCase(), typedName }, options, '|', () => undefined);
    if (outcome.kind === 'applied') formats.set(outcome.format.name, outcome.format);
  }
  return formats;
}
