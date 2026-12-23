import { SudoersLexer, type SudoersToken, type SudoersTokenType } from './SudoersLexer';

export type AliasKind = 'User_Alias' | 'Host_Alias' | 'Runas_Alias' | 'Cmnd_Alias';

export type MemberKind = 'all' | 'alias' | 'word' | 'group' | 'netgroup' | 'network' | 'command' | 'self';

export interface CommandDigest {
  readonly algorithm: string;
  readonly value: string;
}

export interface SudoersMember {
  readonly kind: MemberKind;
  readonly name: string;
  readonly negated: boolean;
  readonly args: string | null;
  readonly digests: readonly CommandDigest[];
}

export interface CommandTags {
  readonly nopasswd?: boolean;
  readonly noexec?: boolean;
  readonly intercept?: boolean;
  readonly setenv?: boolean;
  readonly logInput?: boolean;
  readonly logOutput?: boolean;
  readonly mail?: boolean;
  readonly follow?: boolean;
}

export interface CommandOptions {
  readonly timeout?: number;
  readonly notBefore?: number;
  readonly notAfter?: number;
  readonly cwd?: string;
  readonly chroot?: string;
}

export interface CommandSpec {
  readonly runasUsers: readonly SudoersMember[] | null;
  readonly runasGroups: readonly SudoersMember[] | null;
  readonly tags: CommandTags;
  readonly options: CommandOptions;
  readonly command: SudoersMember;
}

export interface SudoersPrivilege {
  readonly hosts: readonly SudoersMember[];
  readonly commands: readonly CommandSpec[];
}

interface Placed {
  readonly file: string;
  readonly line: number;
  readonly column: number;
}

export interface UserSpec extends Placed {
  readonly users: readonly SudoersMember[];
  readonly privileges: readonly SudoersPrivilege[];
}

export interface SudoersAlias extends Placed {
  readonly kind: AliasKind;
  readonly name: string;
  readonly members: readonly SudoersMember[];
}

export type DefaultsScopeKind = 'user' | 'host' | 'runas' | 'command';

export interface DefaultsScope {
  readonly kind: DefaultsScopeKind;
  readonly members: readonly SudoersMember[];
}

export interface DefaultsSetting extends Placed {
  readonly name: string;
  readonly negated: boolean;
  readonly operator: '=' | '+=' | '-=' | null;
  readonly value: string | null;
  readonly scope: DefaultsScope | null;
}

export interface SudoersTree {
  readonly aliases: ReadonlyMap<string, SudoersAlias>;
  readonly userSpecs: readonly UserSpec[];
  readonly defaults: readonly DefaultsSetting[];
}

export type SudoersDiagnostic =
  | { readonly kind: 'syntax'; readonly file: string; readonly line: number; readonly lines: readonly string[] }
  | { readonly kind: 'warning'; readonly file: string; readonly line: number; readonly text: string };

export interface IncludedFile {
  readonly path: string;
  readonly content: string;
}

export type IncludeOpener = (path: string, directory: boolean, from: string, report: (diagnostic: string) => void) => readonly IncludedFile[] | null;

export function aliasKey(kind: AliasKind, name: string): string {
  return `${kind} ${name}`;
}

export function commandText(member: SudoersMember): string {
  if (member.kind === 'all') return 'ALL';
  return member.args === null ? member.name : `${member.name} ${member.args}`;
}

const SECONDS: Readonly<Record<string, number>> = { d: 86_400, h: 3_600, m: 60, s: 1 };
const INT_MAX = 2_147_483_647;
const MAX_INCLUDE_DEPTH = 128;
const MAX_TILDES = 127;

const TAG_EFFECTS: Readonly<Record<string, readonly [keyof CommandTags, boolean]>> = {
  NOPASSWD: ['nopasswd', true], PASSWD: ['nopasswd', false], NOEXEC: ['noexec', true], EXEC: ['noexec', false],
  INTERCEPT: ['intercept', true], NOINTERCEPT: ['intercept', false], SETENV: ['setenv', true], NOSETENV: ['setenv', false],
  LOG_INPUT: ['logInput', true], NOLOG_INPUT: ['logInput', false], LOG_OUTPUT: ['logOutput', true], NOLOG_OUTPUT: ['logOutput', false],
  MAIL: ['mail', true], NOMAIL: ['mail', false], FOLLOW: ['follow', true], NOFOLLOW: ['follow', false],
};

const DEFAULTS_KINDS: Readonly<Partial<Record<SudoersTokenType, DefaultsScopeKind | null>>> = {
  DEFAULTS: null, DEFAULTS_USER: 'user', DEFAULTS_HOST: 'host', DEFAULTS_RUNAS: 'runas', DEFAULTS_CMND: 'command',
};

const ALIAS_KINDS: Readonly<Partial<Record<SudoersTokenType, AliasKind>>> = {
  USERALIAS: 'User_Alias', HOSTALIAS: 'Host_Alias', RUNASALIAS: 'Runas_Alias', CMNDALIAS: 'Cmnd_Alias',
};

const RESERVED_WORDS: ReadonlySet<SudoersTokenType> = new Set(['ALL', 'CHROOT', 'CWD', 'TIMEOUT', 'NOTBEFORE', 'NOTAFTER', 'ROLE', 'TYPE']);

const USER_TOKENS: Readonly<Partial<Record<SudoersTokenType, MemberKind>>> = {
  ALIAS: 'alias', ALL: 'all', NETGROUP: 'netgroup', USERGROUP: 'group', WORD: 'word',
};
const HOST_TOKENS: Readonly<Partial<Record<SudoersTokenType, MemberKind>>> = {
  ALIAS: 'alias', ALL: 'all', NETGROUP: 'netgroup', NTWKADDR: 'network', WORD: 'word',
};
const GROUP_TOKENS: Readonly<Partial<Record<SudoersTokenType, MemberKind>>> = { ALIAS: 'alias', ALL: 'all', WORD: 'word' };
const COMMAND_TOKENS: Readonly<Partial<Record<SudoersTokenType, MemberKind>>> = { ALIAS: 'alias', ALL: 'all', COMMAND: 'command' };

function parseTimeout(text: string): number | 'invalid' | 'too-large' {
  let total = 0;
  let rest = text;
  let unit = 0;
  const units = 'dhms';
  do {
    const part = /^\s*([+-]?\d+)(.?)/.exec(rest);
    if (part === null) return 'invalid';
    const amount = Number(part[1]);
    if (amount < 0 || amount > INT_MAX) return 'too-large';
    rest = rest.slice(part[0].length);
    let seconds = amount;
    if (part[2] !== '') {
      unit = units.indexOf(part[2].toLowerCase(), unit);
      if (unit === -1) return 'invalid';
      seconds = amount * SECONDS[units[unit]];
    }
    total += seconds;
    if (total > INT_MAX) return 'too-large';
  } while (rest !== '');
  return total;
}

function parseGeneralizedTime(text: string): number | null {
  const parts = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})?(\d{2})?(?:[.,](\d+))?(Z|[+-]\d{2}(?:\d{2})?)?$/.exec(text);
  if (parts === null) return null;
  const [, year, month, day, hour, minute = '0', second = '0', , zone = 'Z'] = parts;
  const fields = [Number(month), Number(day), Number(hour), Number(minute), Number(second)];
  if (fields[0] < 1 || fields[0] > 12 || fields[1] < 1 || fields[1] > 31 || fields[2] > 23 || fields[3] > 59 || fields[4] > 59) return null;
  const offset = zone === 'Z' ? 0 : (zone[0] === '-' ? -1 : 1) * (Number(zone.slice(1, 3)) * 60 + Number(zone.slice(3, 5) || '0'));
  return Date.UTC(Number(year), fields[0] - 1, fields[1], fields[2], fields[3], fields[4]) - offset * 60_000;
}

class Unwinding extends Error {}

class SudoersParser {
  readonly aliases = new Map<string, SudoersAlias>();
  readonly userSpecs: UserSpec[] = [];
  readonly defaults: DefaultsSetting[] = [];
  readonly files: string[] = [];
  readonly diagnostics: SudoersDiagnostic[] = [];
  failed = false;
  unreadable = false;
  private lexer = new SudoersLexer('');
  private lookahead: SudoersToken | null = null;
  private latest: SudoersToken | null = null;
  private file = '';

  constructor(private readonly open: IncludeOpener) {}

  parseFile(file: string, content: string, depth = 0): void {
    const outer = { lexer: this.lexer, lookahead: this.lookahead, latest: this.latest, file: this.file };
    this.lexer = new SudoersLexer(content);
    this.lookahead = null;
    this.latest = null;
    this.file = file;
    this.files.push(file);
    while (this.peek().type !== 'EOF') this.entry(depth);
    ({ lexer: this.lexer, lookahead: this.lookahead, latest: this.latest, file: this.file } = outer);
  }

  private peek(): SudoersToken {
    if (this.lookahead === null) {
      this.lookahead = this.lexer.next();
      this.latest = this.lookahead;
    }
    return this.lookahead;
  }

  private take(): SudoersToken {
    const token = this.peek();
    this.lookahead = null;
    return token;
  }

  private accept(type: SudoersTokenType): boolean {
    if (this.peek().type !== type) return false;
    this.take();
    return true;
  }

  private expect(type: SudoersTokenType): SudoersToken {
    if (this.peek().type !== type) this.refuse();
    return this.take();
  }

  private refuse(message?: string): never {
    this.report(message);
    throw new Unwinding();
  }

  private report(message = 'syntax error'): void {
    this.failed = true;
    const token = this.latest!;
    const text = message === 'syntax error' && token.type === 'ERROR' ? token.text : message;
    const width = Math.min(Math.max(token.end - token.start - 1, 0), MAX_TILDES);
    this.diagnostics.push({
      kind: 'syntax', file: this.file, line: token.line,
      lines: [`${this.file}:${token.line}:${token.start + 1}: ${text}`, token.source.replace(/\n$/, ''), `${' '.repeat(token.start)}^${'~'.repeat(width)}`],
    });
  }

  private entry(depth: number): void {
    try {
      this.statement(depth);
    } catch (error) {
      if (!(error instanceof Unwinding)) throw error;
      while (this.peek().type !== '\n' && this.peek().type !== 'EOF') this.take();
      this.accept('\n');
    }
  }

  private statement(depth: number): void {
    const { type } = this.peek();
    if (type === '\n') { this.take(); return; }
    if (type === 'INCLUDE' || type === 'INCLUDEDIR') { this.include(type === 'INCLUDEDIR', depth); return; }
    const scope = DEFAULTS_KINDS[type];
    if (scope !== undefined) { this.defaultsEntry(scope); return; }
    const alias = ALIAS_KINDS[type];
    if (alias !== undefined) { this.aliasDefinitions(alias); return; }
    this.userSpec();
  }

  private include(directory: boolean, depth: number): void {
    this.take();
    const path = this.expect('WORD').text;
    if (this.peek().type !== '\n') {
      this.report();
      while (this.peek().type !== '\n' && this.peek().type !== 'EOF') this.take();
    }
    const line = this.take().line;
    if (depth > MAX_INCLUDE_DEPTH) {
      this.failed = true;
      this.unreadable = true;
      this.diagnostics.push({ kind: 'warning', file: this.file, line, text: `${path}: too many levels of includes` });
      return;
    }
    const from = this.file;
    const files = this.open(path, directory, from, (text) => { this.diagnostics.push({ kind: 'warning', file: from, line, text }); });
    if (files === null) { this.failed = true; this.unreadable = true; }
    for (const included of files ?? []) this.parseFile(included.path, included.content, depth + 1);
  }

  private defaultsEntry(kind: DefaultsScopeKind | null): void {
    this.take();
    const members = kind === null ? null : kind === 'command' ? this.memberList(() => this.commandMember())
      : this.memberList(() => this.member(kind === 'host' ? HOST_TOKENS : USER_TOKENS));
    const scope = kind === null || members === null ? null : { kind, members };
    const settings: DefaultsSetting[] = [];
    do settings.push(this.setting(scope)); while (this.accept(','));
    this.expect('\n');
    this.defaults.push(...settings);
  }

  private setting(scope: DefaultsScope | null): DefaultsSetting {
    if (this.accept('!')) {
      const name = this.expect('DEFVAR').text;
      return { name, negated: true, operator: null, value: null, scope, ...this.place() };
    }
    const name = this.expect('DEFVAR').text;
    const { type } = this.peek();
    if (type !== '=' && type !== '+' && type !== '-') return { name, negated: false, operator: null, value: null, scope, ...this.place() };
    this.take();
    const value = this.expect('WORD').text;
    return { name, negated: false, operator: type === '=' ? '=' : type === '+' ? '+=' : '-=', value, scope, ...this.place() };
  }

  private place(): Placed {
    const token = this.latest!;
    return { file: this.file, line: token.line, column: token.start + 1 };
  }

  private aliasDefinitions(kind: AliasKind): void {
    this.take();
    do {
      const token = this.peek();
      if (RESERVED_WORDS.has(token.type)) this.refuse(`syntax error, reserved word ${token.text} used as an alias name`);
      const name = this.expect('ALIAS').text;
      const place = this.place();
      this.expect('=');
      const members = kind === 'Cmnd_Alias' ? this.memberList(() => this.commandMember())
        : this.memberList(() => this.member(kind === 'Host_Alias' ? HOST_TOKENS : USER_TOKENS));
      if (this.aliases.has(aliasKey(kind, name))) this.refuse(`Alias "${name}" already defined`);
      this.aliases.set(aliasKey(kind, name), { kind, name, members, ...place });
    } while (this.accept(':'));
    this.expect('\n');
  }

  private userSpec(): void {
    const users = this.memberList(() => this.member(USER_TOKENS));
    const privileges = [this.privilege()];
    while (this.accept(':')) {
      try {
        privileges.push(this.privilege());
      } catch (error) {
        if (!(error instanceof Unwinding)) throw error;
      }
    }
    const end = this.expect('\n');
    this.userSpecs.push({ users, privileges, file: this.file, line: end.line + 1, column: end.start + 1 });
  }

  private memberList(read: () => SudoersMember): SudoersMember[] {
    const members = [read()];
    while (this.accept(',')) members.push(read());
    return members;
  }

  private member(kinds: Readonly<Partial<Record<SudoersTokenType, MemberKind>>>): SudoersMember {
    const negated = this.accept('!');
    const kind = kinds[this.peek().type];
    if (kind === undefined) this.refuse();
    return { kind, name: this.take().text, negated, args: null, digests: [] };
  }

  private commandMember(): SudoersMember {
    const digests: CommandDigest[] = [];
    if (this.peek().type === 'DIGEST_TYPE') {
      do {
        const algorithm = this.expect('DIGEST_TYPE').text;
        this.expect(':');
        digests.push({ algorithm, value: this.expect('DIGEST').text });
      } while (this.accept(','));
    }
    const negated = this.accept('!');
    const kind = COMMAND_TOKENS[this.peek().type];
    if (kind === undefined) this.refuse();
    const token = this.take();
    if (digests.length > 0 && kind === 'alias') this.refuse('a digest requires a path name');
    return { kind, name: token.text, negated, args: token.args, digests };
  }

  private privilege(): SudoersPrivilege {
    const hosts = this.memberList(() => this.member(HOST_TOKENS));
    this.expect('=');
    const commands: CommandSpec[] = [];
    do commands.push(this.commandSpec(commands.at(-1))); while (this.accept(','));
    return { hosts, commands };
  }

  private commandSpec(previous: CommandSpec | undefined): CommandSpec {
    const runas = this.runas();
    const options = this.options();
    const tags: { -readonly [K in keyof CommandTags]: boolean } = {};
    while (this.peek().type === 'TAG') {
      const [name, value] = TAG_EFFECTS[this.take().text];
      tags[name] = value;
    }
    const command = this.commandMember();
    const inherits = runas.users === null && runas.groups === null;
    return {
      runasUsers: inherits ? previous?.runasUsers ?? null : runas.users,
      runasGroups: inherits ? previous?.runasGroups ?? null : runas.groups,
      tags: { ...previous?.tags, ...tags }, options: { ...previous?.options, ...options }, command,
    };
  }

  private runas(): { readonly users: SudoersMember[] | null; readonly groups: SudoersMember[] | null } {
    if (!this.accept('(')) return { users: null, groups: null };
    const oneself: SudoersMember = { kind: 'self', name: '', negated: false, args: null, digests: [] };
    if (this.accept(')')) return { users: [oneself], groups: null };
    const users = this.peek().type === ':' ? null : this.memberList(() => this.member(USER_TOKENS));
    if (!this.accept(':')) { this.expect(')'); return { users, groups: null }; }
    if (users === null && this.accept(')')) return { users: [oneself], groups: null };
    const groups = this.memberList(() => this.member(GROUP_TOKENS));
    this.expect(')');
    return { users, groups };
  }

  private options(): CommandOptions {
    const options: { timeout?: number; notBefore?: number; notAfter?: number; cwd?: string; chroot?: string } = {};
    for (;;) {
      const { type } = this.peek();
      if (type !== 'CWD' && type !== 'CHROOT' && type !== 'TIMEOUT' && type !== 'NOTBEFORE' && type !== 'NOTAFTER' && type !== 'ROLE' && type !== 'TYPE') return options;
      this.take();
      this.expect('=');
      const value = this.expect('WORD').text;
      if (type === 'CWD' || type === 'CHROOT') {
        if (!/^[/~]/.test(value) && value !== '*') this.refuse(`values for "${type}" must start with a '/', '~', or '*'`);
        options[type === 'CWD' ? 'cwd' : 'chroot'] = value;
      } else if (type === 'TIMEOUT') {
        const timeout = parseTimeout(value);
        if (typeof timeout === 'string') this.refuse(timeout === 'too-large' ? 'timeout value too large' : 'invalid timeout value');
        options.timeout = timeout;
      } else if (type === 'NOTBEFORE' || type === 'NOTAFTER') {
        const instant = parseGeneralizedTime(value);
        if (instant === null) this.refuse(`invalid ${type.toLowerCase()} value`);
        options[type === 'NOTBEFORE' ? 'notBefore' : 'notAfter'] = instant;
      }
    }
  }
}

export interface ParsedSudoers extends SudoersTree {
  readonly files: readonly string[];
  readonly diagnostics: readonly SudoersDiagnostic[];
  readonly failed: boolean;
  readonly unreadable: boolean;
}

export function parseSudoers(file: string, content: string, open: IncludeOpener = () => []): ParsedSudoers {
  const parser = new SudoersParser(open);
  parser.parseFile(file, content);
  return { aliases: parser.aliases, userSpecs: parser.userSpecs, defaults: parser.defaults, files: parser.files, diagnostics: parser.diagnostics, failed: parser.failed, unreadable: parser.unreadable };
}

const SUDOERS_QUOTED = ':\\,=#"';

export function quoted(text: string, special: string = SUDOERS_QUOTED): string {
  return [...text].map((character) => (special.includes(character) ? `\\${character}` : character)).join('');
}

export function formatDefaultsSetting(setting: DefaultsSetting): string {
  if (setting.value === null || setting.operator === null) return `${setting.negated ? '!' : ''}${setting.name}`;
  const value = /[ \t]/.test(setting.value) ? `"${quoted(setting.value, '"')}"` : quoted(setting.value);
  return `${setting.name}${setting.operator}${value}`;
}
