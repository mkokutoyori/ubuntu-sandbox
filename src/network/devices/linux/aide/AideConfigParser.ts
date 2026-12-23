import type { RuleType } from './AideAttributes';
import { AideExit, AIDE_EXIT, atPlace, type AideLog, type ConfigPlace } from './AideLog';

export type AttributeOperator = 'group' | '+' | '-';

export interface AttributeTerm {
  readonly operator: AttributeOperator;
  readonly group: string;
}

export interface TextPart {
  readonly kind: 'text' | 'variable';
  readonly value: string;
}

export type ConfigOption =
  | 'database_in' | 'database_out' | 'database_new' | 'database_attrs' | 'warn_dead_symlinks' | 'report_grouped'
  | 'report_summarize_changes' | 'acl_no_symlink_follow' | 'report_level' | 'report_ignore_added_attrs' | 'report_ignore_removed_attrs'
  | 'report_ignore_changed_attrs' | 'report_force_attrs' | 'verbose' | 'log_level' | 'database_add_metadata' | 'report_url'
  | 'report_detailed_init' | 'report_base16' | 'report_quiet' | 'report_append' | 'report_ignore_e2fsattrs' | 'gzip_dbout'
  | 'root_prefix' | 'config_version';

export interface Condition {
  readonly place: ConfigPlace;
  readonly test: 'defined' | 'hostname';
  readonly negated: boolean;
  readonly subject: readonly TextPart[];
}

export type Statement = { readonly place: ConfigPlace } & (
  | { readonly kind: 'option'; readonly option: ConfigOption; readonly text: readonly TextPart[] | null; readonly attributes: readonly AttributeTerm[] | null }
  | { readonly kind: 'include'; readonly path: readonly TextPart[]; readonly regex: readonly TextPart[] | null; readonly execute: boolean }
  | { readonly kind: 'setenv'; readonly variable: string; readonly value: readonly TextPart[] }
  | { readonly kind: 'if'; readonly condition: Condition; readonly then: readonly Statement[]; readonly otherwise: readonly Statement[] }
  | { readonly kind: 'define'; readonly name: string; readonly value: readonly TextPart[] | null }
  | { readonly kind: 'undefine'; readonly name: string }
  | { readonly kind: 'group'; readonly name: string; readonly attributes: readonly AttributeTerm[] }
  | { readonly kind: 'rule'; readonly type: RuleType; readonly path: readonly TextPart[]; readonly kinds: readonly string[]; readonly attributes: readonly AttributeTerm[] }
);

const ATTRIBUTE_OPTIONS: ReadonlySet<string> = new Set([
  'database_attrs', 'report_ignore_added_attrs', 'report_ignore_removed_attrs', 'report_ignore_changed_attrs', 'report_force_attrs',
]);

const TEXT_OPTIONS: ReadonlySet<string> = new Set([
  'database_in', 'database_out', 'database_new', 'warn_dead_symlinks', 'report_grouped', 'report_summarize_changes', 'acl_no_symlink_follow',
  'report_level', 'verbose', 'log_level', 'database_add_metadata', 'report_url', 'report_detailed_init', 'report_base16', 'report_quiet',
  'report_append', 'report_ignore_e2fsattrs', 'gzip_dbout', 'root_prefix', 'config_version',
]);

const DEPRECATED_OPTIONS: Readonly<Record<string, string>> = {
  database: 'database_in', grouped: 'report_grouped', summarize_changes: 'report_summarize_changes',
};

type TokenKind =
  | 'define' | 'undef' | 'ifdef' | 'ifndef' | 'ifhost' | 'ifnhost' | 'else' | 'endif' | 'include' | 'x_include' | 'x_include_setenv'
  | 'selective' | 'equal' | 'negative' | 'option' | 'group' | 'text' | 'variable' | 'expression' | 'space' | 'newline' | '=' | '+' | '-' | ',' | 'end';

interface Token {
  readonly kind: TokenKind;
  readonly value: string;
}

type LexerState = 'config' | 'definition' | 'environment' | 'expression' | 'expression-equals' | 'path' | 'text' | 'texts' | 'text-equals' | 'text-start';

const DIRECTIVE_STATES: ReadonlyArray<readonly [TokenKind, LexerState]> = [
  ['x_include_setenv', 'environment'], ['x_include', 'texts'], ['include', 'texts'], ['define', 'definition'], ['undef', 'definition'],
  ['ifndef', 'text-start'], ['ifnhost', 'text-start'], ['ifdef', 'text-start'], ['ifhost', 'text-start'], ['else', 'config'], ['endif', 'config'],
];

const WORD = /[a-zA-Z0-9_%]+/y;
const ENVIRONMENT_NAME = /[a-zA-Z_]+[a-zA-Z0-9_]*/y;
const EXPRESSION_WORD = /[a-zA-Z0-9_%>]+/y;
const EQUALS = / *= */y;
const BLANKS = /[\t ]+/y;
const LINE_END = /[\t ]*\n/y;
const VARIABLE = /@@\{([a-zA-Z0-9_%]+)\}/y;
const PLAIN_TEXT = /[^@\\ \t\n]+/y;
const ESCAPED = /\\[\\@ ]/y;

class ConfigLexer {
  private at = 0;
  private state: LexerState | null = null;
  private line: ConfigPlace;

  constructor(private readonly file: string, private readonly text: string, private readonly log: AideLog) {
    this.line = { file, number: 0, text: '' };
  }

  get place(): ConfigPlace {
    return this.line;
  }

  next(): Token {
    for (;;) {
      if (this.state === null && !this.openLine()) return { kind: 'end', value: '' };
      if (this.at >= this.text.length) return { kind: 'end', value: '' };
      const token = this.scan();
      if (token !== null) return token;
    }
  }

  private openLine(): boolean {
    while (this.at < this.text.length) {
      const end = this.text.indexOf('\n', this.at);
      const text = this.text.slice(this.at, end < 0 ? undefined : end);
      this.line = { file: this.file, number: this.line.number + 1, text };
      const comment = /^[\t ]*#/.test(text);
      if (end >= 0 && (comment || /^[\t ]*$/.test(text))) {
        this.log.message('config', atPlace({ ...this.line, text: comment ? text : '' }, comment ? '- skip comment line' : '- skip empty line'));
        this.at = end + 1;
        continue;
      }
      this.log.message('config', `${this.file}:${this.line.number}: \u252c '${text}'`);
      this.state = 'config';
      return true;
    }
    return false;
  }

  private take(pattern: RegExp): string | null {
    pattern.lastIndex = this.at;
    const found = pattern.exec(this.text);
    if (found === null) return null;
    this.at += found[0].length;
    return found[0];
  }

  private token(kind: TokenKind, value: string, next: LexerState | null = this.state, shown = value, label: string = kind): Token {
    this.state = next;
    this.log.message('config', `${this.file}:${this.line.number}: \u2502 ${label} (text: '${shown}')`);
    return { kind, value };
  }

  private scan(): Token | null {
    if (this.take(LINE_END) !== null) {
      this.state = null;
      this.log.message('config', `${this.file}:${this.line.number}: \u2534 TNEWLINE (text: '\\n')`);
      return { kind: 'newline', value: '' };
    }
    switch (this.state) {
      case 'config': return this.scanConfig();
      case 'definition': return this.scanWord(WORD, 'variable', 'text-start');
      case 'environment': return this.scanWord(ENVIRONMENT_NAME, 'variable', 'text-start');
      case 'expression': return this.scanExpression();
      case 'expression-equals': return this.scanEquals('expression');
      case 'text-equals': return this.scanEquals('text');
      case 'text-start':
        this.take(BLANKS);
        this.state = 'text';
        return null;
      default: return this.scanText();
    }
  }

  private scanConfig(): Token | null {
    if (this.text[this.at] === '#') {
      const end = this.text.indexOf('\n', this.at);
      this.at = end < 0 ? this.text.length : end;
      return null;
    }
    if (this.take(BLANKS) !== null) return null;
    const rule = (['=/', '/', '!/'] as const).find((opening) => this.text.startsWith(opening, this.at));
    if (rule !== undefined) {
      this.at += rule.length - 1;
      const kind = rule === '/' ? 'selective' : rule === '=/' ? 'equal' : 'negative';
      return this.token(kind, '', 'path', rule.slice(0, -1), { selective: 'TSELRXRULE', equal: 'TEQURXRULE', negative: 'TNEGRXRULE' }[kind]);
    }
    const directive = DIRECTIVE_STATES.find(([name]) => this.text.startsWith(`@@${name}`, this.at));
    if (directive !== undefined) {
      this.at += directive[0].length + 2;
      return this.token(directive[0], '', directive[1], `@@${directive[0]}`);
    }
    const word = this.take(WORD);
    if (word === null) return this.unexpected();
    return this.scanConfigWord(word);
  }

  private scanConfigWord(word: string): Token {
    const replacement = DEPRECATED_OPTIONS[word];
    if (replacement !== undefined) {
      this.log.message('warning', atPlace(this.line, `Using '${word}' is DEPRECATED. Update your config and use '${replacement}' instead`));
      return this.token('option', replacement, 'text-equals', word, `CONFIGOPTION (${replacement})`);
    }
    if (ATTRIBUTE_OPTIONS.has(word)) return this.token('option', word, 'expression-equals', word, `CONFIGOPTION (${word})`);
    if (TEXT_OPTIONS.has(word)) return this.token('option', word, 'text-equals', word, `CONFIGOPTION (${word})`);
    if (/[^a-zA-Z0-9]/.test(word)) {
      this.log.message('warning', atPlace(this.line, 'special characters in group names are DEPRECATED. Update your config and only use alphanumeric characters (A-Za-z0-9)'));
    }
    return this.token('group', word, 'expression-equals', word, 'TGROUP');
  }

  private scanWord(pattern: RegExp, kind: TokenKind, next: LexerState): Token | null {
    if (this.take(BLANKS) !== null) return null;
    const word = this.take(pattern);
    return word === null ? this.unexpected() : this.token(kind, word, next, word, 'TVARIABLE');
  }

  private scanEquals(next: LexerState): Token {
    const found = this.take(EQUALS);
    return found === null ? this.unexpected() : this.token('=', '=', next, found, "'='");
  }

  private scanExpression(): Token | null {
    if (this.take(BLANKS) !== null) return null;
    const word = this.take(EXPRESSION_WORD);
    if (word !== null) return this.token('expression', word, this.state, word, 'TEXPR');
    const operator = this.text[this.at];
    if (operator !== '+' && operator !== '-' && operator !== ',') return this.unexpected();
    this.at++;
    return this.token(operator, operator, this.state, operator, `'${operator}'`);
  }

  private scanText(): Token | null {
    const blanks = this.take(BLANKS);
    if (blanks !== null) {
      if (this.state === 'texts') return this.token('space', '', 'texts', blanks, 'TSPACE');
      this.state = this.state === 'path' ? 'expression' : 'config';
      return null;
    }
    VARIABLE.lastIndex = this.at;
    const variable = VARIABLE.exec(this.text);
    if (variable !== null) {
      this.at += variable[0].length;
      return this.token('variable', variable[1], this.state, variable[1], 'TVARIABLE');
    }
    const plain = this.take(PLAIN_TEXT);
    if (plain !== null) return this.token('text', plain, this.state, plain, 'TSTRING');
    const escaped = this.take(ESCAPED);
    if (escaped !== null) return this.token('text', escaped[1], this.state, escaped, '(escaped) TSTRING');
    const single = this.text[this.at++];
    return this.token('text', single, this.state, single, '(single-character) TSTRING');
  }

  private unexpected(): never {
    return this.log.fail(atPlace(this.line, `unexpected character: '${this.text[this.at]}'`), AIDE_EXIT.invalidConfiguration);
  }
}

const CONDITIONS: Readonly<Partial<Record<TokenKind, Pick<Condition, 'test' | 'negated'>>>> = {
  ifdef: { test: 'defined', negated: false }, ifndef: { test: 'defined', negated: true },
  ifhost: { test: 'hostname', negated: false }, ifnhost: { test: 'hostname', negated: true },
};

class ConfigParser {
  private current: Token;

  constructor(private readonly lexer: ConfigLexer, private readonly log: AideLog) {
    this.current = lexer.next();
  }

  parse(): Statement[] {
    const statements = this.statements();
    if (!this.isAt('end')) this.refuse();
    return statements;
  }

  private isAt(kind: TokenKind): boolean {
    return this.current.kind === kind;
  }

  private refuse(message = 'syntax error'): never {
    this.log.message('error', atPlace(this.lexer.place, message));
    throw new AideExit(AIDE_EXIT.invalidConfiguration);
  }

  private advance(): Token {
    const token = this.current;
    this.current = this.lexer.next();
    return token;
  }

  private expect(kind: TokenKind): Token {
    if (this.current.kind !== kind) this.refuse();
    return this.advance();
  }

  private statements(): Statement[] {
    const statements: Statement[] = [];
    while (!this.isAt('end') && !this.isAt('else') && !this.isAt('endif')) {
      statements.push(this.statement());
      if (this.isAt('end')) this.refuse('syntax error: unexpected token or end of file, expected newline');
      this.expect('newline');
    }
    return statements;
  }

  private statement(): Statement {
    const { place } = this.lexer;
    const token = this.current;
    switch (token.kind) {
      case 'option': return this.option(place);
      case 'group': {
        this.advance();
        this.expect('=');
        return { kind: 'group', place, name: token.value, attributes: this.attributes() };
      }
      case 'define': {
        this.advance();
        const name = this.expect('variable').value;
        return { kind: 'define', place, name, value: this.isText() ? this.text() : null };
      }
      case 'undef':
        this.advance();
        return { kind: 'undefine', place, name: this.expect('variable').value };
      case 'include': case 'x_include': {
        this.advance();
        this.expect('space');
        const path = this.text();
        if (!this.isAt('space')) return { kind: 'include', place, path, regex: null, execute: token.kind === 'x_include' };
        this.advance();
        return { kind: 'include', place, path, regex: this.text(), execute: token.kind === 'x_include' };
      }
      case 'x_include_setenv': {
        this.advance();
        const variable = this.expect('variable').value;
        return { kind: 'setenv', place, variable, value: this.text() };
      }
      case 'ifdef': case 'ifndef': case 'ifhost': case 'ifnhost': return this.conditional(place);
      case 'selective': case 'equal': case 'negative': return this.rule(place, token.kind);
      default: return this.refuse();
    }
  }

  private option(place: ConfigPlace): Statement {
    const option = this.advance().value as ConfigOption;
    this.expect('=');
    return ATTRIBUTE_OPTIONS.has(option)
      ? { kind: 'option', place, option, text: null, attributes: this.attributes() }
      : { kind: 'option', place, option, text: this.text(), attributes: null };
  }

  private conditional(place: ConfigPlace): Statement {
    const test = CONDITIONS[this.advance().kind] as Pick<Condition, 'test' | 'negated'>;
    const condition: Condition = { ...test, place, subject: this.text() };
    this.expect('newline');
    const then = this.branch();
    let otherwise: Statement[] = [];
    if (this.isAt('else')) {
      this.advance();
      this.expect('newline');
      otherwise = this.branch();
    }
    const closing = this.lexer.place;
    this.expect('endif');
    return { kind: 'if', place: closing, condition, then, otherwise };
  }

  private branch(): Statement[] {
    const statements = this.statements();
    if (statements.length === 0) this.refuse();
    return statements;
  }

  private rule(place: ConfigPlace, type: RuleType): Statement {
    this.advance();
    const path = this.text();
    if (!this.isAt('expression')) {
      if (type !== 'negative') this.refuse();
      return { kind: 'rule', place, type, path, kinds: [], attributes: [] };
    }
    const first = this.advance().value;
    const kinds = [first];
    while (this.isAt(',')) {
      this.advance();
      kinds.push(this.expect('expression').value);
    }
    if (type === 'negative') return { kind: 'rule', place, type, path, kinds, attributes: [] };
    if (this.isAt('expression')) return { kind: 'rule', place, type, path, kinds, attributes: this.attributes() };
    if (kinds.length > 1) this.refuse();
    return { kind: 'rule', place, type, path, kinds: [], attributes: this.attributes(first) };
  }

  private attributes(first = this.expect('expression').value): AttributeTerm[] {
    const terms: AttributeTerm[] = [{ operator: 'group', group: first }];
    while (this.isAt('+') || this.isAt('-')) {
      const operator = this.advance().kind as '+' | '-';
      terms.push({ operator, group: this.expect('expression').value });
    }
    return terms;
  }

  private isText(): boolean {
    return this.isAt('text') || this.isAt('variable');
  }

  private text(): TextPart[] {
    if (!this.isText()) this.refuse();
    const parts: TextPart[] = [];
    while (this.isText()) {
      const token = this.advance();
      parts.push({ kind: token.kind as TextPart['kind'], value: token.value });
    }
    return parts;
  }
}

export function parseAideConfiguration(file: string, text: string, log: AideLog): Statement[] {
  return new ConfigParser(new ConfigLexer(file, text, log), log).parse();
}
