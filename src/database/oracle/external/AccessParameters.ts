import { KUP_ERRORS, oracleError } from '../OracleConfig';
import { WHITESPACE, type Enclosure } from '../sqlloader/ControlFile';
import { AccessTokens } from './AccessTokens';
import { cartridgeFailure } from './CartridgeFailure';

export type Trim = 'LDRTRIM' | 'LTRIM' | 'RTRIM' | 'LRTRIM' | 'NOTRIM';

export type Condition =
  | { readonly kind: 'compare'; readonly field: string | null; readonly start: number; readonly end: number; readonly negated: boolean; readonly value: string | null }
  | { readonly kind: 'and' | 'or'; readonly left: Condition; readonly right: Condition };

export interface OutputFile {
  readonly directory: string | null;
  readonly name: string;
}

export type OutputChoice = OutputFile | 'NONE' | null;

export type RecordFormat =
  | { readonly kind: 'NEWLINE' }
  | { readonly kind: 'DELIMITED'; readonly delimiter: string }
  | { readonly kind: 'FIXED'; readonly length: number }
  | { readonly kind: 'VARIABLE'; readonly lengthOfLength: number };

export interface DateFormat {
  readonly type: 'DATE' | 'TIMESTAMP';
  readonly mask: string;
}

export interface FieldStart {
  readonly from: number | '*';
  readonly offset: number;
}

export interface LoaderField {
  readonly name: string;
  position: { readonly start: FieldStart; readonly end: number | null; readonly endIsRelative: boolean } | null;
  datatype: 'CHAR' | 'NUMERIC_EXTERNAL' | 'INTEGER' | 'RECNUM';
  externalType: string;
  length: number | null;
  date: DateFormat | null;
  terminator: string | null;
  terminatorText: string | null;
  enclosure: Enclosure | null;
  trim: Trim;
  nullIf: Condition | null;
  defaultIf: Condition | null;
}

export type Transform =
  | { readonly kind: 'null' }
  | { readonly kind: 'constant'; readonly value: string }
  | { readonly kind: 'field'; readonly field: string }
  | { readonly kind: 'concat'; readonly parts: readonly Transform[] }
  | { readonly kind: 'lobfile'; readonly parts: readonly Transform[]; readonly directory: string | null; readonly binary: boolean };

export interface LoaderParameters {
  records: RecordFormat;
  skip: number;
  ignoreBlankLines: boolean;
  badFile: OutputChoice;
  logFile: OutputChoice;
  discardFile: OutputChoice;
  loadWhen: Condition | null;
  preprocessor: OutputFile | null;
  characterSet: string | null;
  embeddedNewlines: boolean;
  truncateColumns: boolean;
  missingAreNull: boolean;
  rejectAllNull: boolean;
  fields: LoaderField[];
  readonly transforms: Map<string, Transform>;
}

const DEFAULT_CHARACTER_LENGTH = 255;
const BYTES_PER_MASK_CHARACTER = 4;

const FILE_OPTIONS = ['badfile', 'column', 'discardfile', 'fields', 'file_format', 'logfile', 'nodiscardfile', 'nobadfile', 'nologfile', 'records'];
const RECORD_OPTIONS_BEFORE_COLUMN = ['badfile', 'byteordermark', 'characterset'];
const RECORD_OPTIONS_BEFORE_FIELDS = ['compression', 'credential', 'data', 'delimited', 'discardfile', 'dnfs_enable', 'dnfs_disable', 'disable_directory_link_check', 'escape', 'field'];
const RECORD_OPTIONS_LAST = [
  'fixed', 'io_options', 'ignore_blank_lines', 'ignore_header', 'load', 'logfile', 'language', 'nodiscardfile', 'nobadfile', 'nologfile', 'date_cache', 'dnfs_readbuffers',
  'preprocessor', 'readsize', 'string', 'skip', 'territory', 'variable', 'validate_table_data', 'xmltag',
];
const FIELD_LIST_OPTIONS = [
  'all', 'column', 'convert_error', 'csv', 'date_format', 'enclosed', 'ignore_chars_after_eor', '(', 'ltrim', 'lrtrim', 'ldrtrim', 'missing', 'notrim', 'nullif', 'number_format',
  'optionally', 'rtrim', 'remove_quotes', 'reject', 'terminated', 'truncate_columns',
];
const AFTER_FIELD_NAME = [
  'binary_double', 'binary_float', 'comma', 'char', 'convert_error', 'date', 'defaultif', 'decimal', 'double', 'float', 'integer', '(', 'lls', 'lls_compat', 'no', 'nullif',
  'oracle_date', 'oracle_number', 'position', 'raw', 'recnum', ')', 'unsigned', 'varrawc', 'varchar', 'varraw', 'varcharc', 'zoned',
];
const AFTER_CHARACTER_TYPE = [
  'comma', 'convert_error', 'date_format', 'defaultif', 'enclosed', '(', 'ltrim', 'lrtrim', 'ldrtrim', 'lls', 'lls_compat', 'no', 'notrim', 'nullif', 'number_format', 'optionally', ')',
  'rtrim', 'terminated',
];
const AFTER_NUMERIC_TYPE = ['comma', 'convert_error', 'defaultif', 'enclosed', '(', 'lls', 'lls_compat', 'no', 'nullif', 'optionally', ')', 'terminated'];
const DATE_TYPES = ['date', 'interval', 'time', 'timestamp'];
const QUOTED = ['double-quoted-string', 'hexprefix', 'single-quoted-string'];
const TRIMS: readonly Trim[] = ['LDRTRIM', 'LTRIM', 'RTRIM', 'LRTRIM', 'NOTRIM'];
const UNSUPPORTED_TYPES = ['binary_double', 'binary_float', 'double', 'oracle_date', 'oracle_number', 'raw', 'unsigned', 'varrawc', 'varchar', 'varraw', 'varcharc'];
const KEYWORDS: ReadonlySet<string> = new Set([
  ...FILE_OPTIONS, ...RECORD_OPTIONS_BEFORE_COLUMN, ...RECORD_OPTIONS_BEFORE_FIELDS, ...RECORD_OPTIONS_LAST, ...FIELD_LIST_OPTIONS, ...AFTER_FIELD_NAME, ...AFTER_CHARACTER_TYPE, ...DATE_TYPES,
  'by', 'newline', 'when', 'whitespace', 'eof', 'field', 'values', 'are', 'null', 'rows', 'with', 'without', 'embedded', 'and', 'or', 'mask', 'transforms', 'external', 'blanks', 'constant',
  'concat', 'lobfile', 'startof', 'from', 'clob', 'blob',
]);

const recordOptions = (started: boolean, afterFileName: boolean): string[] => [
  ...RECORD_OPTIONS_BEFORE_COLUMN, ...(afterFileName ? ['colon'] : []), ...(started ? ['column'] : []), ...RECORD_OPTIONS_BEFORE_FIELDS, ...(started ? ['fields'] : []), ...RECORD_OPTIONS_LAST,
];

const without = (names: readonly string[], ...removed: readonly string[]): string[] => names.filter(name => !removed.includes(name));

class LoaderParameterParser {
  private readonly tokens: AccessTokens;
  private readonly parameters: LoaderParameters = {
    records: { kind: 'NEWLINE' }, skip: 0, ignoreBlankLines: false, badFile: null, logFile: null, discardFile: null, loadWhen: null, preprocessor: null, characterSet: null, embeddedNewlines: false, truncateColumns: false,
    missingAreNull: false, rejectAllNull: false, fields: [], transforms: new Map(),
  };
  private terminator: { value: string; text: string } | null = null;
  private enclosure: Enclosure | null = null;
  private trim: Trim = 'LDRTRIM';
  private dates: DateFormat[] = [];
  private colonMayFollow = false;

  constructor(source: string, private readonly columns: readonly string[]) {
    this.tokens = new AccessTokens(source, KEYWORDS);
  }

  parse(): LoaderParameters {
    const { tokens } = this;
    let described = false;
    while (!tokens.finished) {
      if (tokens.eat('records')) this.recordClause();
      else if (tokens.eat('fields')) { this.fieldClause(); described = true; break; }
      else if (tokens.is('column')) break;
      else if (!this.fileOption()) tokens.expected(FILE_OPTIONS);
      if (tokens.is('fields')) continue;
    }
    if (!described) this.terminator = { value: ',', text: ',' };
    if (this.parameters.fields.length === 0) this.parameters.fields = this.columns.map(name => this.withDefaults(this.unnamedField(name)));
    if (!tokens.finished) this.columnTransforms();
    this.requireEveryColumn();
    return this.parameters;
  }

  private requireEveryColumn(): void {
    const { fields, transforms } = this.parameters;
    const described = new Set(fields.map(field => field.name));
    const twice = [...transforms.keys()].find(name => described.has(name));
    if (twice !== undefined) throw cartridgeFailure('ODCIEXTTABLEOPEN', oracleError(KUP_ERRORS.FIELD_AND_TRANSFORM, twice));
    const missing = this.columns.find(name => !described.has(name) && !transforms.has(name));
    if (missing !== undefined) throw cartridgeFailure('ODCIEXTTABLEOPEN', oracleError(KUP_ERRORS.COLUMN_NOT_FOUND, missing));
  }

  private recordClause(): void {
    const { tokens } = this;
    let started = false;
    while (!tokens.is('fields') && !tokens.is('column') && !(started && tokens.finished)) {
      const bare = this.colonMayFollow;
      this.colonMayFollow = false;
      if (!this.recordOption()) tokens.expected(recordOptions(started, bare));
      started = true;
    }
  }

  private recordOption(): boolean {
    const { tokens, parameters } = this;
    if (tokens.eat('delimited')) {
      tokens.requireWords('by');
      if (tokens.eat('newline')) parameters.records = { kind: 'NEWLINE' };
      else parameters.records = { kind: 'DELIMITED', delimiter: unescaped(this.quoted(['double-quoted-string', 'hexprefix', 'newline', 'single-quoted-string']).value) };
    } else if (tokens.eat('fixed')) parameters.records = { kind: 'FIXED', length: this.count() };
    else if (tokens.eat('variable')) parameters.records = { kind: 'VARIABLE', lengthOfLength: this.count() };
    else if (tokens.eat('skip') || tokens.eat('ignore_header')) parameters.skip = this.count();
    else if (tokens.eat('readsize') || tokens.eat('date_cache') || tokens.eat('dnfs_readbuffers')) this.count();
    else if (tokens.eat('ignore_blank_lines')) parameters.ignoreBlankLines = true;
    else if (tokens.eat('language') || tokens.eat('territory')) this.assignedName();
    else if (tokens.eat('characterset')) parameters.characterSet = this.assignedName();
    else if (tokens.eat('preprocessor')) parameters.preprocessor = this.programFile();
    else if (tokens.eat('load')) {
      tokens.requireWords('when');
      parameters.loadWhen = this.condition();
    } else if (tokens.eat('data')) {
      tokens.requireWords('is');
      if (!tokens.eat('little') && !tokens.eat('big')) tokens.expected(['big', 'little']);
      tokens.requireWords('endian');
    } else if (tokens.eat('byteordermark')) {
      if (!tokens.eat('check') && !tokens.eat('nocheck')) tokens.expected(['check', 'nocheck']);
    } else if (tokens.eat('string')) {
      tokens.requireWords('sizes', 'are', 'in');
      if (!tokens.eat('bytes') && !tokens.eat('characters')) tokens.expected(['bytes', 'characters']);
    } else if (!tokens.eat('disable_directory_link_check') && !tokens.eat('dnfs_enable') && !tokens.eat('dnfs_disable')) return this.fileOption();
    return true;
  }

  private fileOption(): boolean {
    const { tokens, parameters } = this;
    if (tokens.eat('nologfile')) parameters.logFile = 'NONE';
    else if (tokens.eat('nobadfile')) parameters.badFile = 'NONE';
    else if (tokens.eat('nodiscardfile')) parameters.discardFile = 'NONE';
    else if (tokens.eat('logfile')) parameters.logFile = this.outputFile('log');
    else if (tokens.eat('badfile')) parameters.badFile = this.outputFile('bad');
    else if (tokens.eat('discardfile')) parameters.discardFile = this.outputFile('dsc');
    else return false;
    return true;
  }

  private outputFile(extension: string): OutputFile {
    const { directory, name } = this.outputFileName();
    return { directory, name: /\.[^/]*$/.test(name) ? name : `${name}.${extension}` };
  }

  private programFile(): OutputFile {
    const { tokens } = this;
    const name = this.nameOrString();
    return tokens.eatSymbol(':') ? { directory: name.toUpperCase(), name: this.nameOrString() } : { directory: null, name };
  }

  private outputFileName(): OutputFile {
    const { tokens } = this;
    let name = this.nameOrString();
    let directory: string | null = null;
    this.colonMayFollow = true;
    if (tokens.eatSymbol(':')) {
      this.colonMayFollow = false;
      directory = name.toUpperCase();
      name = tokens.finished ? '' : tokens.advance().text;
    }
    return { directory, name };
  }

  private assignedName(): string {
    return this.tokens.eatSymbol('=') ? this.nameOrString() : this.nameOrString(['double-quoted-string', 'equal', 'identifier', 'single-quoted-string']);
  }

  private nameOrString(expected: readonly string[] = ['double-quoted-string', 'identifier', 'single-quoted-string']): string {
    const { tokens } = this;
    if (tokens.atKeyword || (tokens.current.kind !== 'word' && tokens.current.kind !== 'string')) tokens.expected(expected);
    return tokens.advance().text;
  }

  private count(): number {
    return this.tokens.eatSymbol('=') ? this.tokens.number() : this.tokens.number('equal');
  }

  private quoted(names: readonly string[] = QUOTED): { value: string; text: string } {
    const { tokens } = this;
    const hexadecimal = tokens.eatSymbol('0x', '0X');
    if (tokens.current.kind !== 'string') tokens.expected(names);
    const { text } = tokens.advance();
    return hexadecimal ? { value: text.replace(/../g, pair => String.fromCharCode(parseInt(pair, 16))), text } : { value: text, text };
  }

  private condition(): Condition {
    let left = this.comparison();
    for (;;) {
      const kind = this.tokens.eat('and') ? 'and' : this.tokens.eat('or') ? 'or' : null;
      if (kind === null) return left;
      left = { kind, left, right: this.comparison() };
    }
  }

  private comparison(): Condition {
    const { tokens } = this;
    if (tokens.current.text === '(' && tokens.next.kind !== 'number') {
      tokens.advance();
      const inner = this.condition();
      tokens.requireSymbol(')');
      return inner;
    }
    let field: string | null = null;
    let start = 0;
    let end = 0;
    if (tokens.eatSymbol('(')) {
      start = tokens.number();
      end = tokens.eatSymbol(':', '-') ? tokens.number() : start;
      tokens.requireSymbol(')');
    } else {
      if (tokens.current.kind !== 'word' && tokens.current.kind !== 'string') tokens.expected(['(', 'identifier']);
      field = tokens.current.kind === 'word' ? tokens.advance().text.toUpperCase() : tokens.advance().text;
    }
    const negated = tokens.eatSymbol('!=', '<>', '^=');
    if (!negated && !tokens.eatSymbol('=')) tokens.expected(['equal', 'notequal']);
    if (tokens.eat('blanks')) return { kind: 'compare', field, start, end, negated, value: null };
    const value = tokens.current.kind === 'word' ? tokens.advance().text : this.quoted().value;
    return { kind: 'compare', field, start, end, negated, value };
  }

  private fieldClause(): void {
    const { tokens, parameters } = this;
    let enclosedLast = false;
    while (!tokens.finished && !tokens.is('column')) {
      const afterEnclosure = enclosedLast;
      enclosedLast = false;
      if (tokens.eat('terminated')) this.terminator = this.termination();
      else if (tokens.is('enclosed') || tokens.is('optionally')) {
        this.enclosure = this.enclosing();
        enclosedLast = true;
      } else if (this.trimming()) continue;
      else if (tokens.eat('missing')) {
        tokens.requireWords('field', 'values', 'are', 'null');
        parameters.missingAreNull = true;
      } else if (tokens.eat('reject')) {
        tokens.requireWords('rows', 'with', 'all', 'null', 'fields');
        parameters.rejectAllNull = true;
      } else if (tokens.eat('csv')) {
        if (tokens.eat('with')) parameters.embeddedNewlines = true;
        else if (!tokens.eat('without')) tokens.expected(['with', 'without']);
        tokens.requireWords('embedded');
        this.terminator = { value: ',', text: ',' };
        this.enclosure = { open: '"', close: '"', optional: true };
      } else if (tokens.eat('truncate_columns')) parameters.truncateColumns = true;
      else if (tokens.eat('date_format')) this.dates.push(this.dateFormat(this.columns[0] ?? ''));
      else if (tokens.eatSymbol('(')) {
        this.fieldList();
        if (!tokens.finished && !tokens.is('column')) tokens.expected(['column']);
      } else tokens.expected(afterEnclosure ? ['and', ...FIELD_LIST_OPTIONS] : FIELD_LIST_OPTIONS);
    }
  }

  private termination(): { value: string; text: string } {
    const { tokens } = this;
    tokens.requireWords('by');
    if (tokens.eat('whitespace')) return { value: WHITESPACE, text: WHITESPACE };
    if (tokens.eat('eof')) return { value: '\u0000', text: 'eof' };
    const { value, text } = this.quoted(['double-quoted-string', 'eof', 'hexprefix', 'single-quoted-string', 'whitespace']);
    return { value: unescaped(value), text };
  }

  private enclosing(): Enclosure {
    const { tokens } = this;
    const optional = tokens.eat('optionally');
    tokens.requireWords('enclosed', 'by');
    const open = this.quoted().value;
    return { open, close: tokens.eat('and') ? this.quoted().value : open, optional };
  }

  private trimming(): boolean {
    const chosen = TRIMS.find(trim => this.tokens.eat(trim.toLowerCase()));
    if (chosen !== undefined) this.trim = chosen;
    return chosen !== undefined;
  }

  private dateFormat(column: string): DateFormat {
    const { tokens } = this;
    const type = tokens.eat('date') ? 'DATE' : tokens.eat('timestamp') ? 'TIMESTAMP' : tokens.expected(DATE_TYPES);
    if (tokens.next.kind === 'string') tokens.eat('mask');
    if (tokens.current.kind === 'word') throw cartridgeFailure('ODCIEXTTABLEOPEN', oracleError(KUP_ERRORS.DATE_MASK, tokens.is('mask') ? tokens.next.text : tokens.current.text, column));
    return { type, mask: this.quoted().value };
  }

  private unnamedField(name: string): LoaderField {
    return {
      name, position: null, datatype: 'CHAR', externalType: '', length: null, date: null, terminator: null, terminatorText: null, enclosure: null, trim: this.trim, nullIf: null, defaultIf: null,
    };
  }

  private withDefaults(field: LoaderField): LoaderField {
    if (field.terminator === null && field.enclosure === null) {
      field.terminator = this.terminator?.value ?? null;
      field.terminatorText = this.terminator?.text ?? null;
      field.enclosure = this.enclosure;
    }
    if (field.length === null) {
      const { position } = field;
      field.length = position !== null && position.end !== null && position.start.from !== '*' && !position.endIsRelative ? position.end - position.start.from + 1
        : field.date !== null ? field.date.mask.length * BYTES_PER_MASK_CHARACTER : field.datatype === 'NUMERIC_EXTERNAL' ? 1 : DEFAULT_CHARACTER_LENGTH;
    }
    return field;
  }

  private fieldList(): void {
    const { tokens, parameters } = this;
    do parameters.fields.push(this.field()); while (tokens.eatSymbol(','));
    tokens.requireSymbol(')');
  }

  private field(): LoaderField {
    const { tokens } = this;
    if (tokens.current.kind !== 'word' && tokens.current.kind !== 'string') tokens.expected(['identifier']);
    const name = tokens.current.kind === 'word' ? tokens.advance().text.toUpperCase() : tokens.advance().text;
    const field = this.unnamedField(name);
    if (tokens.is('position') || tokens.current.text === '(') this.position(field);
    const following = this.datatype(field);
    this.fieldOptions(field, following);
    return this.withDefaults(field);
  }

  private position(field: LoaderField): void {
    const { tokens } = this;
    tokens.eat('position');
    tokens.requireSymbol('(');
    let start: FieldStart;
    if (tokens.eatSymbol('*')) {
      const forward = tokens.eatSymbol('+');
      start = { from: '*', offset: forward ? tokens.number() : tokens.eatSymbol('-') ? -tokens.number() : 0 };
    } else start = { from: tokens.number('asterisk'), offset: 0 };
    let end: number | null = null;
    let endIsRelative = false;
    if (tokens.eatSymbol(':', '-')) {
      endIsRelative = tokens.eatSymbol('+');
      if (tokens.current.kind !== 'number') tokens.expected(endIsRelative ? ['number'] : ['number', 'plussign']);
      end = tokens.number();
    }
    if (!tokens.eatSymbol(')')) tokens.expected(end === null ? ['colon', 'minussign', ')'] : [')']);
    field.position = { start, end, endIsRelative };
  }

  private datatype(field: LoaderField): string[] {
    const { tokens } = this;
    if (tokens.eat('recnum')) {
      field.datatype = 'RECNUM';
      return ['comma', ')'];
    }
    if (tokens.eat('char')) return this.sized(field, AFTER_CHARACTER_TYPE);
    if (tokens.eat('date')) {
      this.sized(field, AFTER_CHARACTER_TYPE);
      if (tokens.current.kind === 'string' || tokens.is('mask')) {
        tokens.eat('mask');
        field.date = { type: 'DATE', mask: this.quoted().value };
      } else field.date = { type: 'DATE', mask: 'DD-MON-RR' };
      return without(AFTER_CHARACTER_TYPE, '(');
    }
    const numeric = ['integer', 'decimal', 'zoned', 'float'].find(type => tokens.eat(type));
    if (numeric !== undefined) {
      field.externalType = numeric.charAt(0).toUpperCase() + numeric.slice(1);
      if (tokens.eat('external')) field.datatype = 'NUMERIC_EXTERNAL';
      else if (numeric === 'integer') field.datatype = 'INTEGER';
      else tokens.expected(['external']);
      return this.sized(field, AFTER_NUMERIC_TYPE);
    }
    if (UNSUPPORTED_TYPES.some(type => tokens.is(type))) throw cartridgeFailure('ODCIEXTTABLEOPEN', KUP_ERRORS.INVALID_DATATYPE);
    return AFTER_FIELD_NAME;
  }

  private sized(field: LoaderField, following: string[]): string[] {
    const { tokens } = this;
    if (!tokens.eatSymbol('(')) return following;
    field.length = tokens.number();
    tokens.requireSymbol(')');
    return without(following, '(');
  }

  private fieldOptions(field: LoaderField, following: readonly string[]): void {
    const { tokens } = this;
    const trim = this.trim;
    let allowed = following;
    while (tokens.current.text !== ',' && tokens.current.text !== ')') {
      if (tokens.eat('terminated')) {
        const { value, text } = this.termination();
        field.terminator = value;
        field.terminatorText = text;
        allowed = without(allowed, '(', 'terminated');
      } else if (tokens.is('enclosed') || tokens.is('optionally')) {
        field.enclosure = this.enclosing();
        field.terminator ??= this.terminator?.value ?? null;
        field.terminatorText ??= this.terminator?.text ?? null;
      } else if (tokens.eat('date_format')) field.date = this.dateFormat(field.name);
      else if (tokens.eat('nullif')) field.nullIf = this.condition();
      else if (tokens.eat('defaultif')) field.defaultIf = this.condition();
      else if (this.trimming()) field.trim = this.trim;
      else tokens.expected(allowed);
    }
    this.trim = trim;
  }

  private columnTransforms(): void {
    const { tokens, parameters } = this;
    tokens.requireWords('column', 'transforms');
    if (!tokens.eatSymbol('(')) tokens.expected(['(']);
    do {
      if (tokens.current.kind !== 'word' && tokens.current.kind !== 'string') tokens.expected(['identifier']);
      const column = tokens.current.kind === 'word' ? tokens.advance().text.toUpperCase() : tokens.advance().text;
      tokens.requireWords('from');
      parameters.transforms.set(column, this.transform());
    } while (tokens.eatSymbol(','));
    tokens.requireSymbol(')');
  }

  private transform(): Transform {
    const { tokens } = this;
    if (tokens.eat('null')) return { kind: 'null' };
    if (tokens.eat('concat')) return { kind: 'concat', parts: this.parts() };
    if (tokens.eat('lobfile')) {
      const parts = this.parts();
      let directory: string | null = null;
      if (tokens.eat('from')) {
        tokens.requireSymbol('(');
        directory = this.nameOrString().toUpperCase();
        tokens.requireSymbol(')');
      }
      const binary = tokens.eat('blob');
      if (!binary) tokens.eat('clob');
      return { kind: 'lobfile', parts, directory, binary };
    }
    return this.part();
  }

  private parts(): Transform[] {
    const { tokens } = this;
    tokens.requireSymbol('(');
    const parts: Transform[] = [];
    do parts.push(this.part()); while (tokens.eatSymbol(','));
    tokens.requireSymbol(')');
    return parts;
  }

  private part(): Transform {
    const { tokens } = this;
    if (tokens.eat('constant')) return { kind: 'constant', value: this.quoted().value };
    if (tokens.current.kind !== 'word') tokens.expected(['concat', 'constant', 'identifier', 'lobfile', 'null', 'startof']);
    return { kind: 'field', field: tokens.advance().text.toUpperCase() };
  }
}

function unescaped(text: string): string {
  return text.replace(/\\([ntr\\])/g, (_, escape: string) => ({ n: '\n', t: '\t', r: '\r' })[escape] ?? escape);
}

export function parseLoaderParameters(source: string, columns: readonly string[]): LoaderParameters {
  return new LoaderParameterParser(source, columns).parse();
}

export interface DataPumpAccessParameters {
  logFile: OutputChoice;
}

const DATA_PUMP_OPTIONS = ['compression', 'credential', 'encryption', 'hadoop_trailers', 'isc_disabled', 'logfile', 'nologfile', 'validate_table_data', 'version'];

export function parseDataPumpParameters(source: string): DataPumpAccessParameters {
  const tokens = new AccessTokens(source, new Set([...DATA_PUMP_OPTIONS, 'enabled', 'disabled', 'basic', 'low', 'medium', 'high', 'compatible', 'latest']));
  const parameters: DataPumpAccessParameters = { logFile: null };
  while (!tokens.finished) {
    if (tokens.eat('nologfile')) parameters.logFile = 'NONE';
    else if (tokens.eat('logfile')) {
      tokens.eatSymbol('=');
      let name = tokens.advance().text;
      let directory: string | null = null;
      if (tokens.eatSymbol(':')) {
        directory = name.toUpperCase();
        name = tokens.advance().text;
      }
      parameters.logFile = { directory, name: /\.[^/]*$/.test(name) ? name : `${name}.log` };
    } else if (tokens.eat('compression') || tokens.eat('encryption')) {
      if (!tokens.eat('enabled') && !tokens.eat('disabled')) tokens.expected(['disabled', 'enabled']);
      for (const level of ['basic', 'low', 'medium', 'high']) tokens.eat(level);
    } else if (tokens.eat('version')) tokens.advance();
    else tokens.expected(DATA_PUMP_OPTIONS);
  }
  return parameters;
}
