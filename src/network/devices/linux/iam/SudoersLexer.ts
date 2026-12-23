import { fileTextOfWireString, wireStringOfFileText } from '@/crypto/encoding';

export type SudoersTokenType =
  | 'COMMAND' | 'ALIAS' | 'DEFVAR' | 'NTWKADDR' | 'NETGROUP' | 'USERGROUP' | 'WORD' | 'DIGEST'
  | 'INCLUDE' | 'INCLUDEDIR' | 'DEFAULTS' | 'DEFAULTS_HOST' | 'DEFAULTS_USER' | 'DEFAULTS_RUNAS' | 'DEFAULTS_CMND'
  | 'TAG' | 'ALL' | 'HOSTALIAS' | 'CMNDALIAS' | 'USERALIAS' | 'RUNASALIAS' | 'DIGEST_TYPE'
  | 'CWD' | 'CHROOT' | 'TIMEOUT' | 'NOTBEFORE' | 'NOTAFTER' | 'ROLE' | 'TYPE'
  | ':' | '=' | ',' | '!' | '+' | '-' | '(' | ')' | '\n' | 'ERROR' | 'NOMATCH' | 'EOF';

export interface SudoersToken {
  readonly type: SudoersTokenType;
  readonly text: string;
  readonly args: string | null;
  readonly line: number;
  readonly start: number;
  readonly end: number;
  readonly source: string;
}

type State = 'INITIAL' | 'GOTDEFS' | 'STARTDEFS' | 'INDEFS' | 'INSTR' | 'GOTCMND' | 'WANTDIGEST' | 'GOTINC' | 'EXPECTPATH';

type Emitted = { readonly type: SudoersTokenType; readonly text?: string; readonly args?: string | null } | null;

interface Rule {
  readonly states: readonly State[];
  readonly patterns: readonly RegExp[];
  readonly atLineStart?: boolean;
  readonly act: (lexer: SudoersLexer, text: string) => Emitted;
}

const EVERY_STATE: readonly State[] = ['INITIAL', 'GOTDEFS', 'STARTDEFS', 'INDEFS', 'INSTR', 'GOTCMND', 'WANTDIGEST', 'GOTINC', 'EXPECTPATH'];
const INCLUSIVE: readonly State[] = ['INITIAL', 'GOTDEFS', 'WANTDIGEST', 'EXPECTPATH'];

const HEX16 = '[0-9A-Fa-f]{1,4}';
const OCTET = '(?:25[0-5]|2[0-4][0-9]|1?[0-9]{1,2})';
const IPV4 = `${OCTET}(?:\\.${OCTET}){3}`;
const IPV6 = `(?:(?:${HEX16})?:){2,7}(?:${HEX16})?`;
const IPV6_MAPPED = `(?:(?:${HEX16})?:){2,6}:${IPV4}`;
const WORD = '(?:[^#>!=:,() \\t\\r\\n\\\\"]|\\\\[^\\t\\n])+';
const ID = '#-?[0-9]+';
const PATH = '\\/(?:\\\\[,:= \\t#]|[^,:=\\\\ \\t\\r\\n#])+';
const ENVAR = '(?:[^#!=, \\t\\r\\n\\\\"]|\\\\[^\\r\\n])(?:[^#=, \\t\\r\\n\\\\"]|\\\\[^\\r\\n])*';

const sticky = (source: string): RegExp => new RegExp(source, 'y');

const DIGEST_BYTES: Readonly<Record<string, number>> = { sha224: 28, sha256: 32, sha384: 48, sha512: 64 };

const TAGS = [
  'NOPASSWD', 'PASSWD', 'NOEXEC', 'EXEC', 'INTERCEPT', 'NOINTERCEPT', 'SETENV', 'NOSETENV', 'LOG_OUTPUT', 'NOLOG_OUTPUT',
  'LOG_INPUT', 'NOLOG_INPUT', 'MAIL', 'NOMAIL', 'FOLLOW', 'NOFOLLOW',
] as const;

const DEFAULTS_SCOPES: Readonly<Record<string, SudoersTokenType>> = {
  ':': 'DEFAULTS_USER', '>': 'DEFAULTS_RUNAS', '@': 'DEFAULTS_HOST', '!': 'DEFAULTS_CMND',
};

const ALIAS_KEYWORDS: Readonly<Record<string, SudoersTokenType>> = { H: 'HOSTALIAS', C: 'CMNDALIAS', U: 'USERALIAS', R: 'RUNASALIAS' };

function collapsed(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '\\' || i === text.length - 1) { out += text[i]; continue; }
    const hex = /^\\x([0-9A-Fa-f]{2})/.exec(text.slice(i));
    if (hex !== null) { out += String.fromCharCode(Number.parseInt(hex[1], 16)); i += 3; continue; }
    out += text[++i];
  }
  return out;
}

function commandPath(text: string): string {
  const path = text.replace(/\\([,:= \t#])/g, '$1');
  return path.endsWith('/sudoedit') ? 'sudoedit' : path;
}

function hasOneCompression(address: string): boolean {
  return address.split('/').every((part) => (part.match(/::/g) ?? []).length <= 1);
}

const RULES: readonly Rule[] = [
  { states: ['GOTDEFS'], patterns: [sticky('[ \\t]*,[ \\t]*')], act: () => ({ type: ',' }) },
  { states: ['GOTDEFS'], patterns: [sticky('[ \\t]+')], act: (lexer) => lexer.enter('STARTDEFS') },
  { states: ['STARTDEFS'], patterns: [sticky('[a-z_]+')], act: (lexer, text) => { lexer.enter('INDEFS'); return { type: 'DEFVAR', text }; } },
  { states: ['INDEFS'], patterns: [sticky(',')], act: (lexer) => { lexer.enter('STARTDEFS'); return { type: ',' }; } },
  { states: ['INDEFS'], patterns: [sticky('=')], act: () => ({ type: '=' }) },
  { states: ['INDEFS'], patterns: [sticky('\\+=')], act: () => ({ type: '+' }) },
  { states: ['INDEFS'], patterns: [sticky('-=')], act: () => ({ type: '-' }) },
  { states: ['INDEFS'], patterns: [sticky('"')], act: (lexer) => lexer.openString(lexer.currentState) },
  { states: ['INDEFS'], patterns: [sticky(ENVAR)], act: (_lexer, text) => ({ type: 'WORD', text: collapsed(text) }) },

  { states: ['INSTR'], patterns: [sticky('\\\\[ \\t]*\\r?\\n[ \\t]*')], act: (lexer) => lexer.continueLine() },
  { states: ['INSTR'], patterns: [sticky('"')], act: (lexer) => lexer.closeString() },
  { states: ['INSTR'], patterns: [sticky('\\\\')], act: (lexer, text) => lexer.appendString(text) },
  { states: ['INSTR'], patterns: [sticky('(?:\\\\"|[^"\\r\\n\\\\])+')], act: (lexer, text) => lexer.appendString(text) },

  { states: ['GOTCMND'], patterns: [sticky('\\\\[*?\\[\\]!]')], act: (lexer, text) => lexer.appendArgument(text) },
  { states: ['GOTCMND'], patterns: [sticky('\\\\[:\\\\,= \\t#]')], act: (lexer, text) => lexer.appendArgument(text.slice(1)) },
  { states: ['GOTCMND'], patterns: [sticky('[#:,=\\r\\n]')], act: (lexer) => lexer.closeCommand() },
  { states: ['GOTCMND'], patterns: [sticky('[^#\\\\:, \\t\\r\\n]+')], act: (lexer, text) => lexer.appendArgument(text) },

  { states: ['WANTDIGEST'], patterns: [sticky('[0-9A-Fa-f]+')], act: (lexer, text) => lexer.digest(text, text.length === lexer.digestBytes * 2) },
  {
    states: ['WANTDIGEST'], patterns: [sticky('[A-Za-z0-9+/=]+')],
    act: (lexer, text) => lexer.digest(text, text.length === (text.endsWith('=') ? 4 * Math.floor((lexer.digestBytes + 2) / 3) : Math.floor((4 * lexer.digestBytes + 2) / 3))),
  },

  { states: ['INITIAL'], patterns: [sticky('@include')], act: (lexer) => lexer.directive('INCLUDE') },
  { states: ['INITIAL'], patterns: [sticky('@includedir')], act: (lexer) => lexer.directive('INCLUDEDIR') },
  {
    states: ['INITIAL'], atLineStart: true, patterns: [sticky('#include[ \\t]+.*(?:\\r?\\n)?')],
    act: (lexer) => { lexer.keepOnly('#include'.length); return lexer.directive('INCLUDE'); },
  },
  {
    states: ['INITIAL'], atLineStart: true, patterns: [sticky('#includedir[ \\t]+.*(?:\\r?\\n)?')],
    act: (lexer) => { lexer.keepOnly('#includedir'.length); return lexer.directive('INCLUDEDIR'); },
  },
  {
    states: ['INITIAL'], atLineStart: true, patterns: [sticky(`[ \\t]*Defaults(?:[:@>!][ \\t]*!*"?(?:${ID}|${WORD}))?`)],
    act: (lexer, text) => {
      if (lexer.continued) return lexer.invalidContinuation();
      const keyword = text.indexOf('Defaults') + 'Defaults'.length;
      lexer.enter('GOTDEFS');
      const scope = DEFAULTS_SCOPES[text[keyword] ?? ''];
      if (scope === undefined) return { type: 'DEFAULTS' };
      lexer.keepOnly(keyword + 1 + (/^[ \t]*/.exec(text.slice(keyword + 1))?.[0].length ?? 0));
      return { type: scope };
    },
  },
  {
    states: ['INITIAL'], atLineStart: true, patterns: [sticky('[ \\t]*(?:Host|Cmnd|Cmd|User|Runas)_Alias')],
    act: (lexer, text) => (lexer.continued ? lexer.invalidContinuation() : { type: ALIAS_KEYWORDS[text.trimStart()[0]] }),
  },
  ...TAGS.map((tag): Rule => ({ states: INCLUSIVE, patterns: [sticky(`${tag}[ \\t]*:`)], act: () => ({ type: 'TAG', text: tag }) })),
  {
    states: ['INITIAL', 'GOTDEFS'], patterns: [sticky('\\+|%:|%')],
    act: (lexer, text) => lexer.fail(text[0] === '+' ? 'empty netgroup' : 'empty group'),
  },
  { states: INCLUSIVE, patterns: [sticky(`\\+${WORD}`)], act: (_lexer, text) => ({ type: 'NETGROUP', text: collapsed(text) }) },
  { states: INCLUSIVE, patterns: [sticky(`%:?(?:${WORD}|${ID})`)], act: (_lexer, text) => ({ type: 'USERGROUP', text: collapsed(text) }) },
  {
    states: INCLUSIVE, patterns: [sticky(`${IPV4}(?:\\/${IPV4})?`), sticky(`${IPV4}\\/(?:3[0-2]|[12]?[0-9])`)],
    act: (_lexer, text) => ({ type: 'NTWKADDR', text }),
  },
  {
    states: INCLUSIVE,
    patterns: [IPV6, IPV6_MAPPED].flatMap((address) => [
      sticky(address), sticky(`${address}\\/${IPV6}`), sticky(`${address}\\/${IPV6_MAPPED}`),
      sticky(`${address}\\/(?:12[0-8]|1[01][0-9]|[1-9][0-9]|[0-9])`),
    ]),
    act: (lexer, text) => (hasOneCompression(text) ? { type: 'NTWKADDR', text } : lexer.fail('invalid IPv6 address')),
  },
  { states: INCLUSIVE, patterns: [sticky('ALL')], act: () => ({ type: 'ALL', text: 'ALL' }) },
  { states: ['INITIAL'], patterns: [sticky('TIMEOUT')], act: () => ({ type: 'TIMEOUT', text: 'CMND_TIMEOUT' }) },
  { states: ['INITIAL'], patterns: [sticky('NOTBEFORE')], act: () => ({ type: 'NOTBEFORE', text: 'NOTBEFORE' }) },
  { states: ['INITIAL'], patterns: [sticky('NOTAFTER')], act: () => ({ type: 'NOTAFTER', text: 'NOTAFTER' }) },
  { states: ['INITIAL'], patterns: [sticky('CWD')], act: (lexer) => lexer.pathOption('CWD') },
  { states: ['INITIAL'], patterns: [sticky('CHROOT')], act: (lexer) => lexer.pathOption('CHROOT') },
  { states: ['INITIAL'], patterns: [sticky('ROLE')], act: () => ({ type: 'ROLE', text: 'ROLE' }) },
  { states: ['INITIAL'], patterns: [sticky('TYPE')], act: () => ({ type: 'TYPE', text: 'TYPE' }) },
  { states: INCLUSIVE, patterns: [sticky('[A-Z][A-Z0-9_]*')], act: (_lexer, text) => ({ type: 'ALIAS', text }) },
  { states: ['GOTDEFS'], patterns: [sticky(PATH), sticky('sudoedit')], act: (_lexer, text) => ({ type: 'COMMAND', text: commandPath(text), args: null }) },
  { states: INCLUSIVE, patterns: [sticky('sha224|sha256|sha384|sha512')], act: (lexer, text) => { lexer.expectDigest(text); return { type: 'DIGEST_TYPE', text }; } },
  { states: INCLUSIVE, patterns: [sticky('sudoedit')], act: (lexer, text) => lexer.openCommand(commandPath(text)) },
  {
    states: ['EXPECTPATH'], patterns: [sticky(PATH), sticky(WORD)],
    act: (lexer, text) => { lexer.leavePathOption(); return { type: 'WORD', text: collapsed(text) }; },
  },
  {
    states: INCLUSIVE, patterns: [sticky(PATH)],
    act: (lexer, text) => (text.endsWith('/') ? { type: 'COMMAND', text: commandPath(text), args: null } : lexer.openCommand(commandPath(text))),
  },
  { states: ['INITIAL', 'GOTDEFS'], patterns: [sticky('"')], act: (lexer) => lexer.openString(lexer.currentState) },
  { states: ['INITIAL', 'GOTDEFS'], patterns: [sticky(ID), sticky(WORD)], act: (_lexer, text) => ({ type: 'WORD', text: collapsed(text) }) },
  {
    states: ['GOTINC'], patterns: [sticky('[^"\\s](?:\\\\[ \\t]|\\S)*')],
    act: (lexer, text) => { lexer.enter('INITIAL'); return { type: 'WORD', text: collapsed(text) }; },
  },
  { states: ['GOTINC'], patterns: [sticky('"')], act: (lexer) => lexer.openString('INITIAL') },
  ...(['(', ')', ',', '=', ':'] as const).map((symbol): Rule => ({ states: INCLUSIVE, patterns: [sticky(`\\${symbol}`)], act: () => ({ type: symbol }) })),
  { states: EVERY_STATE, patterns: [sticky('!+')], act: (_lexer, text) => (text.length % 2 === 1 ? { type: '!' } : null) },
  { states: EVERY_STATE, patterns: [sticky('\\r?\\n')], act: (lexer) => lexer.endLine() },
  { states: EVERY_STATE, patterns: [sticky('[ \\t]+')], act: (lexer) => lexer.sawSpace() },
  { states: EVERY_STATE, patterns: [sticky('\\\\[ \\t]*\\r?\\n')], act: (lexer) => { lexer.sawSpace(); return lexer.continueLine(); } },
  {
    states: ['INITIAL', 'STARTDEFS', 'INDEFS'], patterns: [sticky('#(?:-[^\\r\\n0-9].*|[^\\r\\n0-9-].*)?(?:\\r?\\n)?')],
    act: (lexer, text) => lexer.endComment(text),
  },
  { states: EVERY_STATE, patterns: [sticky('.')], act: () => ({ type: 'NOMATCH' }) },
];

const RULES_BY_STATE = Object.fromEntries(
  EVERY_STATE.map((state) => [state, RULES.filter((rule) => rule.states.includes(state))]),
) as unknown as Readonly<Record<State, readonly Rule[]>>;

export class SudoersLexer {
  private readonly lines: readonly string[];
  private readonly endsWithNewline: boolean;
  private lineIndex = 0;
  private offset = 0;
  private tokenStart = 0;
  private tokenEnd = 0;
  private lineNumber = 1;
  private state: State = 'INITIAL';
  private stateBefore: State = 'INITIAL';
  private spaced = false;
  private string: string | null = null;
  private command: { path: string; args: string | null } = { path: '', args: null };
  private wantedDigest = 0;
  private source = '';
  continued = false;

  constructor(text: string) {
    const content = wireStringOfFileText(text).replace(/\0[^\n]*/g, '');
    this.endsWithNewline = content.endsWith('\n');
    const complete = content === '' || this.endsWithNewline ? content : `${content}\n`;
    this.lines = complete.match(/[^\n]*\n/g) ?? [];
  }

  get currentState(): State { return this.state; }
  get digestBytes(): number { return this.wantedDigest; }

  next(): SudoersToken {
    for (;;) {
      if (this.offset >= (this.lines[this.lineIndex] ?? '').length) {
        if (this.offset > 0) { this.lineIndex++; this.offset = 0; }
        if (this.lineIndex >= this.lines.length) return this.token({ type: 'EOF' }, this.lineNumber);
      }
      const buffer = this.lines[this.lineIndex];
      this.source = buffer;
      const { rule, text } = this.longestMatch(buffer);
      this.tokenStart = this.offset;
      this.tokenEnd = this.offset + text.length;
      this.offset = this.tokenEnd;
      const line = this.lineNumber;
      const emitted = rule.act(this, text);
      this.offset = this.tokenEnd;
      if (emitted !== null) return this.token(emitted, line);
    }
  }

  private token(emitted: NonNullable<Emitted>, line: number): SudoersToken {
    const readable = (written: string | null | undefined): string | null => (written === null || written === undefined ? null : fileTextOfWireString(written));
    return { type: emitted.type, text: readable(emitted.text) ?? '', args: readable(emitted.args), line, start: this.tokenStart, end: this.tokenEnd, source: fileTextOfWireString(this.source) };
  }

  private longestMatch(buffer: string): { readonly rule: Rule; readonly text: string } {
    let best: { rule: Rule; text: string } | null = null;
    const upcoming = this.state === 'INSTR' ? buffer + (this.lines[this.lineIndex + 1] ?? '') : buffer;
    for (const rule of RULES_BY_STATE[this.state]) {
      if (rule.atLineStart === true && this.offset !== 0) continue;
      for (const pattern of rule.patterns) {
        pattern.lastIndex = this.offset;
        const text = pattern.exec(upcoming)?.[0];
        if (text !== undefined && text !== '' && (best === null || text.length > best.text.length)) best = { rule, text };
      }
    }
    return best ?? { rule: RULES[RULES.length - 1], text: buffer[this.offset] };
  }

  enter(state: State): null {
    this.state = state;
    return null;
  }

  keepOnly(length: number): void { this.tokenEnd = this.tokenStart + length; }

  sawSpace(): null {
    this.spaced = true;
    return null;
  }

  fail(message: string): Emitted { return { type: 'ERROR', text: message }; }

  invalidContinuation(): Emitted { return this.fail('invalid line continuation'); }

  directive(type: 'INCLUDE' | 'INCLUDEDIR'): Emitted {
    if (this.continued) return this.invalidContinuation();
    this.enter('GOTINC');
    return { type };
  }

  pathOption(type: 'CWD' | 'CHROOT'): Emitted {
    this.stateBefore = this.state;
    this.enter('EXPECTPATH');
    return { type, text: type };
  }

  leavePathOption(): void { this.enter(this.stateBefore); }

  expectDigest(algorithm: string): void {
    this.wantedDigest = DIGEST_BYTES[algorithm];
    this.enter('WANTDIGEST');
  }

  digest(text: string, complete: boolean): Emitted {
    this.enter('INITIAL');
    return complete ? { type: 'DIGEST', text } : null;
  }

  openString(resumed: State): null {
    this.string = null;
    this.stateBefore = resumed;
    return this.enter('INSTR');
  }

  appendString(text: string): null {
    this.string = (this.string ?? '') + collapsed(text);
    return null;
  }

  closeString(): Emitted {
    this.enter(this.stateBefore);
    const text = this.string;
    if (text === null) return this.fail('empty string');
    if (this.state !== 'INITIAL' && this.state !== 'GOTDEFS') return { type: 'WORD', text };
    if (text[0] === '%') return text === '%' || text === '%:' ? this.fail('empty group') : { type: 'USERGROUP', text };
    if (text[0] === '+') return text === '+' ? this.fail('empty netgroup') : { type: 'NETGROUP', text };
    return { type: 'WORD', text };
  }

  openCommand(path: string): null {
    this.command = { path, args: null };
    return this.enter('GOTCMND');
  }

  appendArgument(text: string): null {
    this.command.args = this.command.args === null ? text : `${this.command.args}${this.spaced ? ' ' : ''}${text}`;
    this.spaced = false;
    return null;
  }

  closeCommand(): Emitted {
    this.enter('INITIAL');
    this.keepOnly(0);
    return { type: 'COMMAND', text: this.command.path, args: this.command.args };
  }

  continueLine(): null {
    this.lineNumber++;
    this.continued = true;
    if (this.tokenEnd > this.source.length) {
      const consumed = this.tokenEnd - this.source.length;
      this.lineIndex++;
      this.source = this.lines[this.lineIndex] ?? '';
      this.tokenStart = 0;
      this.tokenEnd = consumed;
    }
    return null;
  }

  endComment(text: string): Emitted {
    if (text.endsWith('\n')) return this.endLine();
    const atEndOfFile = !this.endsWithNewline && this.lineIndex === this.lines.length - 1;
    return atEndOfFile ? { type: '\n' } : this.fail('Success');
  }

  endLine(): Emitted {
    if (this.state === 'INSTR') {
      this.enter('INITIAL');
      this.keepOnly(0);
      return this.fail('unexpected line break in string');
    }
    this.enter('INITIAL');
    this.lineNumber++;
    this.continued = false;
    return { type: '\n' };
  }
}
