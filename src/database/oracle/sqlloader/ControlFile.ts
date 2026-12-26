import type { BinaryLayout, CountedDatatype, FixedDatatype } from './BinaryFields';
import { SQLLDR_ERRORS, oracleError } from '../OracleConfig';

export type LoadMethod = 'INSERT' | 'APPEND' | 'REPLACE' | 'TRUNCATE';
export type FieldSource = 'DATA' | 'CONSTANT' | 'RECNUM' | 'SYSDATE' | 'SEQUENCE' | 'EXPRESSION';
export type FillerKind = 'FILLER' | 'BOUNDFILLER';
export type FieldDatatype = 'CHARACTER' | 'DATE' | 'DATETIME' | FixedDatatype | CountedDatatype;

export type FieldTrim = 'LEFT' | 'RIGHT' | 'BOTH' | 'NONE';

export interface Enclosure {
  readonly open: string;
  readonly close: string;
  readonly optional: boolean;
}

export interface FieldPosition {
  readonly start: number | '*';
  readonly skip?: number;
  readonly end: number | null;
}

export interface FieldCondition {
  readonly field: string | null;
  readonly start: number;
  readonly end: number;
  readonly negated: boolean;
  readonly value: string | 'BLANKS';
  readonly blanks: boolean;
}

export interface FieldSpec {
  readonly name: string;
  source: FieldSource;
  filler: FillerKind | null;
  position: FieldPosition | null;
  datatype: FieldDatatype;
  length: number | null;
  mask: string | null;
  terminator: string | null;
  enclosure: Enclosure | null;
  nullIf: FieldCondition | null;
  defaultIf: FieldCondition | null;
  constant: string;
  sequence: { start: number | 'MAX' | 'COUNT'; increment: number } | null;
  sqlString: string | null;
  trim?: FieldTrim;
  layout?: BinaryLayout;
}

export interface TableSpec {
  readonly schema: string | null;
  readonly name: string;
  readonly label: string;
  method: LoadMethod;
  when: FieldCondition[];
  terminator: string | null;
  enclosure: Enclosure | null;
  trailingNullCols: boolean;
  readonly fields: FieldSpec[];
}

export interface InfileSpec {
  readonly name: string;
  badfile: string | null;
  discardfile: string | null;
  discardMax: number | null;
}

export interface ControlFile {
  readonly options: Map<string, string>;
  readonly infiles: InfileSpec[];
  readonly tables: TableSpec[];
  readonly inlineData: string | null;
}

export const WHITESPACE = 'WHITESPACE';

export class ControlFileError extends Error {
  constructor(readonly lines: readonly string[]) { super(lines.join('\n')); }
}

interface Token {
  readonly kind: 'word' | 'string' | 'symbol' | 'number';
  readonly text: string;
  readonly quote: string;
  readonly line: number;
  readonly column: number;
}

const TOKEN = /--[^\n]*|\s+|"(?:[^"]|"")*"|'(?:[^']|'')*'|\d+|[A-Za-z_$#][\w$#.]*|./gsy;
const METHODS = ['INSERT', 'APPEND', 'REPLACE', 'TRUNCATE'] as const;
const EXTERNAL_TYPES = ['DECIMAL', 'ZONED', 'FLOAT'];
const BEGIN_DATA = /(^|\n)[ \t]*BEGINDATA[ \t]*(\r?\n|$)/i;

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let line = 1;
  let lineStart = 0;
  for (const match of source.matchAll(TOKEN)) {
    const text = match[0];
    const column = match.index - lineStart;
    if (/^(?:["'])/.test(text) && text.length > 1) {
      const quote = text[0];
      tokens.push({ kind: 'string', text: text.slice(1, -1).split(quote + quote).join(quote), quote, line, column });
    } else if (!/^(?:--|\s)/.test(text)) {
      tokens.push({ kind: /^\d/.test(text) ? 'number' : /^[A-Za-z_$#]/.test(text) ? 'word' : 'symbol', text, quote: '', line, column });
    }
    const breaks = text.split('\n').length - 1;
    if (breaks > 0) {
      line += breaks;
      lineStart = match.index + text.lastIndexOf('\n') + 1;
    }
  }
  return tokens;
}

class ControlFileParser {
  private index = 0;
  private readonly tokens: Token[];
  private readonly lines: string[];

  constructor(source: string, private readonly inlineData: string | null) {
    this.tokens = tokenize(source);
    this.lines = source.split(/\r?\n/);
  }

  parse(): ControlFile {
    const options = this.options();
    if (!this.eat('UNRECOVERABLE')) this.eat('RECOVERABLE');
    if (!this.eat('LOAD')) this.expected('keyword LOAD');
    this.eat('DATA');
    if (this.eat('CHARACTERSET')) this.identifier();
    const infiles: InfileSpec[] = [];
    while (this.eat('INFILE') || this.eat('INDDN')) infiles.push(this.infile());
    const method = this.method() ?? 'INSERT';
    const tables: TableSpec[] = [];
    while (this.eat('INTO')) tables.push(this.table(method));
    if (tables.length === 0 || this.current !== undefined) this.expected('keyword INTO');
    return { options, infiles, tables, inlineData: this.inlineData };
  }

  private get current(): Token | undefined { return this.tokens[this.index]; }

  private expected(what: string): never {
    const found = this.current;
    if (found === undefined) {
      const line = this.tokens[this.tokens.length - 1]?.line ?? 1;
      throw new ControlFileError([oracleError(SQLLDR_ERRORS.SYNTAX, line), `Expecting ${what}, found end of file.`]);
    }
    const text = found.kind === 'string' ? `${found.quote}${found.text}${found.quote}` : found.text;
    throw new ControlFileError([
      oracleError(SQLLDR_ERRORS.SYNTAX, found.line), `Expecting ${what}, found "${text}".`, this.lines[found.line - 1], `${' '.repeat(found.column)}^`,
    ]);
  }

  private is(word: string): boolean {
    return this.current?.kind === 'word' && this.current.text.toUpperCase() === word;
  }

  private eat(word: string): boolean {
    if (!this.is(word)) return false;
    this.index += 1;
    return true;
  }

  private symbol(text: string): boolean {
    if (this.current?.kind !== 'symbol' || this.current.text !== text) return false;
    this.index += 1;
    return true;
  }

  private require(text: string): void {
    if (!this.symbol(text)) this.expected(`"${text}"`);
  }

  private identifier(): Token {
    const token = this.current;
    if (token === undefined || (token.kind !== 'word' && token.kind !== 'string')) return this.expected('identifier');
    this.index += 1;
    return token;
  }

  private string(): string {
    const token = this.current;
    if (token?.kind !== 'string') return this.expected('quoted string');
    this.index += 1;
    return token.text;
  }

  private number(): number {
    const token = this.current;
    if (token?.kind !== 'number') return this.expected('positive integer');
    this.index += 1;
    return Number(token.text);
  }

  private options(): Map<string, string> {
    const options = new Map<string, string>();
    if (!this.eat('OPTIONS')) return options;
    this.require('(');
    do {
      const key = this.identifier().text.toUpperCase();
      this.require('=');
      const values: string[] = [];
      const grouped = this.symbol('(');
      do values.push(this.optionValue()); while (grouped && this.symbol(','));
      if (grouped) this.require(')');
      options.set(key, values.join(','));
    } while (this.symbol(','));
    this.require(')');
    return options;
  }

  private optionValue(): string {
    const token = this.current;
    if (token === undefined || token.kind === 'symbol') return this.expected('option value');
    this.index += 1;
    return token.text;
  }

  private fileName(): string {
    if (this.symbol('*')) return '*';
    const first = this.identifier();
    if (first.kind === 'string') return first.text;
    let name = first.text;
    let end = first.column + first.text.length;
    for (let next = this.current; next !== undefined && next.kind !== 'string' && next.line === first.line && next.column === end; next = this.current) {
      name += next.text;
      end += next.text.length;
      this.index += 1;
    }
    return name;
  }

  private infile(): InfileSpec {
    const infile: InfileSpec = { name: this.fileName(), badfile: null, discardfile: null, discardMax: null };
    for (;;) {
      if (this.eat('BADFILE') || this.eat('BADDN')) infile.badfile = this.fileName();
      else if (this.eat('DISCARDFILE') || this.eat('DISCARDDN')) infile.discardfile = this.fileName();
      else if (this.eat('DISCARDMAX') || this.eat('DISCARDS')) infile.discardMax = this.number();
      else return infile;
    }
  }

  private method(): LoadMethod | null {
    return METHODS.find(method => this.eat(method)) ?? null;
  }

  private table(inherited: LoadMethod): TableSpec {
    if (!this.eat('TABLE')) this.expected('keyword TABLE');
    const parts = [this.namePart()];
    if (this.symbol('.')) parts.push(this.namePart());
    const names = parts.flatMap(part => part.names);
    const table: TableSpec = {
      schema: names.length > 1 ? names[0] : null, name: names[names.length - 1], label: parts.map(part => part.label).join('.'),
      method: inherited, when: [], terminator: null, enclosure: null, trailingNullCols: false, fields: [],
    };
    for (;;) {
      const method = this.method();
      if (method !== null) { table.method = method; continue; }
      if (this.eat('WHEN')) { do table.when.push(this.condition()); while (this.eat('AND')); continue; }
      if (this.eat('TRAILING')) { this.eat('NULLCOLS'); table.trailingNullCols = true; continue; }
      if (this.eat('FIELDS')) continue;
      if (!this.delimiters(table)) break;
    }
    this.require('(');
    do table.fields.push(this.field(table)); while (this.symbol(','));
    if (!this.symbol(')')) this.expected('"," or ")"');
    return table;
  }

  private namePart(): { names: string[]; label: string } {
    const token = this.identifier();
    if (token.kind === 'string') return { names: [token.text], label: `"${token.text}"` };
    const upper = token.text.toUpperCase();
    return { names: upper.split('.'), label: upper };
  }

  private delimiters(target: { terminator: string | null; enclosure: Enclosure | null }): boolean {
    if (this.eat('TERMINATED')) {
      this.eat('BY');
      target.terminator = this.eat('WHITESPACE') ? WHITESPACE : this.delimiter();
      return true;
    }
    const optional = this.eat('OPTIONALLY');
    if (!this.eat('ENCLOSED')) return optional ? this.expected('keyword ENCLOSED') : false;
    this.eat('BY');
    const open = this.delimiter();
    target.enclosure = { open, close: this.eat('AND') ? this.delimiter() : open, optional };
    return true;
  }

  private delimiter(): string {
    if (!this.eat('X')) return this.string();
    return this.string().replace(/../g, pair => String.fromCharCode(parseInt(pair, 16)));
  }

  private condition(): FieldCondition {
    const parenthesis = this.symbol('(');
    let field: string | null = null;
    let start = 0;
    let end = 0;
    if (this.current?.kind === 'number') {
      start = this.number();
      end = this.symbol(':') || this.symbol('-') ? this.number() : start;
      if (parenthesis) this.require(')');
    } else {
      field = this.identifier().text.toUpperCase();
    }
    const negated = (this.symbol('<') && this.symbol('>')) || (this.symbol('!') && this.symbol('='));
    if (!negated) this.require('=');
    const blanks = this.eat('BLANKS');
    const value = blanks ? '' : this.delimiter();
    if (parenthesis && field !== null) this.require(')');
    return { field, start, end: field === null && !blanks ? Math.max(end, start + value.length - 1) : end, negated, value, blanks };
  }

  private field(table: TableSpec): FieldSpec {
    const name = this.identifier();
    const field: FieldSpec = {
      name: name.kind === 'string' ? name.text : name.text.toUpperCase(), source: 'DATA', filler: null, position: null, datatype: 'CHARACTER', length: null, mask: null,
      terminator: null, enclosure: null, nullIf: null, defaultIf: null, constant: '', sequence: null, sqlString: null,
    };
    let delimited = false;
    for (;;) {
      if (this.eat('FILLER')) field.filler = 'FILLER';
      else if (this.eat('BOUNDFILLER')) field.filler = 'BOUNDFILLER';
      else if (this.eat('POSITION')) field.position = this.position();
      else if (this.eat('CONSTANT')) { field.source = 'CONSTANT'; field.constant = this.constant(); }
      else if (this.eat('RECNUM')) field.source = 'RECNUM';
      else if (this.eat('SYSDATE')) field.source = 'SYSDATE';
      else if (this.eat('SEQUENCE')) { field.source = 'SEQUENCE'; field.sequence = this.sequence(); }
      else if (this.eat('EXPRESSION')) { field.source = 'EXPRESSION'; field.sqlString = this.sqlString(field.name); }
      else if (this.eat('NULLIF')) field.nullIf = this.condition();
      else if (this.eat('DEFAULTIF')) field.defaultIf = this.condition();
      else if (this.current?.kind === 'string') field.sqlString = this.sqlString(field.name);
      else if (this.delimiters(field)) delimited = true;
      else if (!this.datatype(field)) break;
    }
    if (field.source === 'DATA' && field.datatype !== 'INTEGER' && !delimited) {
      field.terminator = table.terminator;
      field.enclosure = table.enclosure;
    } else if (delimited) {
      field.terminator ??= field.enclosure === null ? table.terminator : null;
    }
    return field;
  }

  private position(): FieldPosition {
    this.require('(');
    const start = this.symbol('*') ? '*' : this.number();
    const end = this.symbol(':') || this.symbol('-') ? this.number() : null;
    this.require(')');
    return { start, end };
  }

  private constant(): string {
    const token = this.current;
    if (token === undefined || token.kind === 'symbol') return this.expected('constant');
    this.index += 1;
    return token.text;
  }

  private sequence(): { start: number | 'MAX' | 'COUNT'; increment: number } {
    this.require('(');
    const start = this.eat('MAX') ? 'MAX' : this.eat('COUNT') ? 'COUNT' : this.number();
    const increment = this.symbol(',') ? this.number() : 1;
    this.require(')');
    return { start, increment };
  }

  private sqlString(column: string): string {
    if (this.current?.quote !== '"') throw new ControlFileError([oracleError(SQLLDR_ERRORS.SQL_STRING_QUOTES, column)]);
    return this.string();
  }

  private datatype(field: FieldSpec): boolean {
    const external = EXTERNAL_TYPES.find(type => this.is(type) && this.tokens[this.index + 1]?.text.toUpperCase() === 'EXTERNAL');
    if (external !== undefined) this.index += 2;
    else if (this.eat('INTEGER')) field.datatype = this.eat('EXTERNAL') ? 'CHARACTER' : 'INTEGER';
    else if (this.eat('DATE')) field.datatype = 'DATE';
    else if (this.eat('TIMESTAMP')) field.datatype = 'DATETIME';
    else if (!this.eat('CHAR')) return false;
    if (this.symbol('(')) { field.length = this.number(); this.require(')'); }
    if ((field.datatype === 'DATE' || field.datatype === 'DATETIME') && this.current?.kind === 'string') field.mask = this.string();
    return true;
  }
}

export function parseControlFile(source: string): ControlFile {
  const marker = BEGIN_DATA.exec(source);
  const head = marker === null ? source : source.slice(0, marker.index + marker[1].length);
  return new ControlFileParser(head, marker === null ? null : source.slice(marker.index + marker[0].length)).parse();
}
