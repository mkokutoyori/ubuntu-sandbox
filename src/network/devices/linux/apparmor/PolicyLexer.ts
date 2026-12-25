export type TokenKind =
  | 'TOK_ID' | 'TOK_CONDID' | 'TOK_CONDLISTID' | 'TOK_CARET' | 'TOK_OPEN' | 'TOK_CLOSE' | 'TOK_MODE' | 'TOK_END_OF_RULE' | 'TOK_EQUALS' | 'TOK_ARROW'
  | 'TOK_ADD_ASSIGN' | 'TOK_LE' | 'TOK_SET_VAR' | 'TOK_BOOL_VAR' | 'TOK_VALUE' | 'TOK_IF' | 'TOK_ELSE' | 'TOK_NOT' | 'TOK_DEFINED' | 'TOK_CHANGE_PROFILE'
  | 'TOK_NETWORK' | 'TOK_UNIX' | 'TOK_CREATE' | 'TOK_SHUTDOWN' | 'TOK_ACCEPT' | 'TOK_CONNECT' | 'TOK_LISTEN' | 'TOK_SETOPT' | 'TOK_GETOPT' | 'TOK_SETATTR'
  | 'TOK_GETATTR' | 'TOK_HAT' | 'TOK_UNSAFE' | 'TOK_SAFE' | 'TOK_COLON' | 'TOK_LINK' | 'TOK_OWNER' | 'TOK_OTHER' | 'TOK_SUBSET' | 'TOK_AUDIT' | 'TOK_DENY'
  | 'TOK_ALLOW' | 'TOK_PROFILE' | 'TOK_SET' | 'TOK_ALIAS' | 'TOK_PTRACE' | 'TOK_OPENPAREN' | 'TOK_CLOSEPAREN' | 'TOK_FILE' | 'TOK_MOUNT' | 'TOK_REMOUNT'
  | 'TOK_UMOUNT' | 'TOK_PIVOTROOT' | 'TOK_IN' | 'TOK_DBUS' | 'TOK_SIGNAL' | 'TOK_SEND' | 'TOK_RECEIVE' | 'TOK_BIND' | 'TOK_READ' | 'TOK_WRITE'
  | 'TOK_EAVESDROP' | 'TOK_PEER' | 'TOK_TRACE' | 'TOK_TRACEDBY' | 'TOK_READBY' | 'TOK_ABI' | 'TOK_RLIMIT' | 'TOK_CAPABILITY' | 'end of file';

export interface Token {
  readonly kind: TokenKind;
  readonly text: string;
  readonly searched?: boolean;
}

export interface PolicySource {
  open(filename: string, searched: boolean): readonly IncludedFile[] | null;
  describe(filename: string, searched: boolean): string;
}

export interface IncludedFile {
  readonly path: string;
  readonly content: string;
}

export class PolicySyntaxError extends Error {
  constructor(readonly reason: string, readonly file: string | null, readonly line: number) { super(reason); }
}

type State =
  | 'INITIAL' | 'SUB_ID' | 'SUB_ID_WS' | 'SUB_VALUE' | 'EXTCOND_MODE' | 'EXTCONDLIST_MODE' | 'NETWORK_MODE' | 'LIST_VAL_MODE' | 'LIST_COND_MODE'
  | 'LIST_COND_VAL' | 'LIST_COND_PAREN_VAL' | 'ASSIGN_MODE' | 'RLIMIT_MODE' | 'MOUNT_MODE' | 'DBUS_MODE' | 'SIGNAL_MODE' | 'PTRACE_MODE' | 'UNIX_MODE'
  | 'CHANGE_PROFILE_MODE' | 'INCLUDE' | 'INCLUDE_EXISTS' | 'ABI_MODE';

interface Buffer {
  readonly path: string | null;
  readonly text: string;
  position: number;
  line: number;
}

interface LexRule {
  readonly states: readonly State[];
  readonly pattern: RegExp;
  readonly trailing?: RegExp;
  readonly act: (lexer: PolicyLexer, text: string) => Token | null;
}

const ID = '(?:[^ \\t\\r\\n"!,]|,[^ \\t\\r\\n"!,]|\\\\ |\\\\\\t|\\\\"|\\\\!|\\\\,)';
const INC_ID = '(?:[^ \\t\\r\\n"!,<>]|,[^ \\t\\r\\n"!,<>]|\\\\ |\\\\\\t|\\\\"|\\\\!|\\\\,)';
const POST_VAR_ID = '(?:[^ \\t\\n"!,=+]|,[^ \\t\\n"!,=+]|\\\\ |\\\\\\t|\\\\"|\\\\!|\\\\,|\\\\\\(|\\\\\\))';
const LIST_VALUE_ID = '(?:[^ \\t\\n"!,()]|\\\\ |\\\\\\t|\\\\"|\\\\!|\\\\,|\\\\\\(|\\\\\\))+';
const QUOTED_LIST_VALUE_ID = '"(?:\\\\"|[^\\0"])+"';
const QUOTED_ID = '"(?:\\\\"|[^\\0"])*"';
const IDS_NOEQ = '[^ \\t\\n"!,=()+&](?:[^ \\t\\n"!,=)]|,[^ \\t\\n"!,=)])*';
const VARIABLE_NAME = '[A-Za-z][A-Za-z0-9_]*';
const SET_VARIABLE = `@(?:\\{${VARIABLE_NAME}\\}|${VARIABLE_NAME})`;
const LABEL = `(?:/|${SET_VARIABLE}${POST_VAR_ID}|:|&)${ID}*`;
const QUOTED_LABEL = '"(?:/|@|:|&)(?:\\\\"|[^\\0"])*"';
const MODES = '(?:[RrWwaLlMmkXx]|[PpCc][Xx]|[PpCc]?[IiUu][Xx])+';

const KEYWORDS: Readonly<Record<string, TokenKind>> = {
  network: 'TOK_NETWORK', unix: 'TOK_UNIX', capability: 'TOK_CAPABILITY', if: 'TOK_IF', else: 'TOK_ELSE', not: 'TOK_NOT', defined: 'TOK_DEFINED',
  change_profile: 'TOK_CHANGE_PROFILE', unsafe: 'TOK_UNSAFE', safe: 'TOK_SAFE', link: 'TOK_LINK', owner: 'TOK_OWNER', user: 'TOK_OWNER', other: 'TOK_OTHER',
  subset: 'TOK_SUBSET', audit: 'TOK_AUDIT', deny: 'TOK_DENY', allow: 'TOK_ALLOW', set: 'TOK_SET', rlimit: 'TOK_RLIMIT', alias: 'TOK_ALIAS', rewrite: 'TOK_ALIAS',
  ptrace: 'TOK_PTRACE', file: 'TOK_FILE', mount: 'TOK_MOUNT', remount: 'TOK_REMOUNT', umount: 'TOK_UMOUNT', unmount: 'TOK_UMOUNT', pivot_root: 'TOK_PIVOTROOT',
  in: 'TOK_IN', dbus: 'TOK_DBUS', signal: 'TOK_SIGNAL', send: 'TOK_SEND', receive: 'TOK_RECEIVE', bind: 'TOK_BIND', read: 'TOK_READ', write: 'TOK_WRITE',
  eavesdrop: 'TOK_EAVESDROP', peer: 'TOK_PEER', trace: 'TOK_TRACE', tracedby: 'TOK_TRACEDBY', readby: 'TOK_READBY', abi: 'TOK_ABI',
};

const KEYWORD_STATES: Partial<Record<TokenKind, State>> = {
  TOK_RLIMIT: 'RLIMIT_MODE', TOK_NETWORK: 'NETWORK_MODE', TOK_CHANGE_PROFILE: 'CHANGE_PROFILE_MODE', TOK_MOUNT: 'MOUNT_MODE', TOK_REMOUNT: 'MOUNT_MODE',
  TOK_UMOUNT: 'MOUNT_MODE', TOK_DBUS: 'DBUS_MODE', TOK_SIGNAL: 'SIGNAL_MODE', TOK_PTRACE: 'PTRACE_MODE', TOK_UNIX: 'UNIX_MODE', TOK_ABI: 'ABI_MODE',
};

const CONDITION_STATES: readonly State[] = ['INITIAL', 'MOUNT_MODE', 'DBUS_MODE', 'SIGNAL_MODE', 'PTRACE_MODE', 'UNIX_MODE'];
const IPC_STATES: readonly State[] = ['DBUS_MODE', 'SIGNAL_MODE', 'PTRACE_MODE', 'UNIX_MODE'];
const RULE_STATES: readonly State[] = ['INITIAL', 'NETWORK_MODE', 'RLIMIT_MODE', 'CHANGE_PROFILE_MODE', 'MOUNT_MODE', ...IPC_STATES, 'ABI_MODE'];
const BLANK_STATES: readonly State[] = [
  'INITIAL', 'SUB_ID_WS', 'INCLUDE', 'INCLUDE_EXISTS', 'LIST_VAL_MODE', 'EXTCOND_MODE', 'LIST_COND_VAL', 'LIST_COND_PAREN_VAL', 'LIST_COND_MODE',
  'EXTCONDLIST_MODE', 'ASSIGN_MODE', 'NETWORK_MODE', 'CHANGE_PROFILE_MODE', 'RLIMIT_MODE', 'MOUNT_MODE', ...IPC_STATES, 'ABI_MODE',
];
const NEWLINE_STATES = BLANK_STATES.filter((state) => state !== 'ASSIGN_MODE');

const sticky = (source: string): RegExp => new RegExp(source, 'y');
const SPECIAL = '*?[]{}^,\\';

function octal(text: string): { code: number; length: number } | null {
  const digits = /^[0-3]?[0-7]{1,2}/.exec(text);
  return digits === null ? null : { code: parseInt(digits[0], 8), length: digits[0].length };
}

const NAMED_ESCAPES: Readonly<Record<string, string>> = { a: '\x07', e: '\x1b', f: '\f', n: '\n', r: '\r', t: '\t', '"': '"', '\\': '\\' };

export function unquoted(text: string): string {
  const inner = text.startsWith('"') ? text.slice(1, -1) : text;
  return inner.replace(/\\([0-3]?[0-7]{1,2}|[^])/g, (whole, escaped: string) => {
    const named = NAMED_ESCAPES[escaped] ?? (octal(escaped) === null ? undefined : String.fromCharCode(octal(escaped)!.code));
    if (named === undefined) return whole;
    return SPECIAL.includes(named) ? `\\${named}` : named;
  });
}

const literal = (states: readonly State[], text: string, kind: TokenKind): LexRule => ({
  states, pattern: sticky(text.replace(/[(){}^+*?.|$]/g, '\\$&')), act: (_lexer, found) => ({ kind, text: found }),
});
const pushing = (states: readonly State[], source: string, state: State, kind: TokenKind, trailing?: string): LexRule => ({
  states, pattern: sticky(source), ...(trailing === undefined ? {} : { trailing: sticky(trailing) }),
  act: (lexer, text) => { lexer.push(state); return { kind, text: unquoted(text) }; },
});
const popping = (states: readonly State[], source: string, kind: TokenKind): LexRule => ({
  states, pattern: sticky(source), act: (lexer, text) => { lexer.pop(); return { kind, text: unquoted(text) }; },
});
const beginning = (states: readonly State[], source: string, state: State, kind: TokenKind, trailing?: string): LexRule => ({
  states, pattern: sticky(source), ...(trailing === undefined ? {} : { trailing: sticky(trailing) }),
  act: (lexer, text) => { lexer.begin(state); return { kind, text }; },
});
const naming = (states: readonly State[], source: string, kind: TokenKind, trailing?: string): LexRule => ({
  states, pattern: sticky(source), ...(trailing === undefined ? {} : { trailing: sticky(trailing) }), act: (_lexer, text) => ({ kind, text: unquoted(text) }),
});
const skipping = (states: readonly State[], source: string): LexRule => ({ states, pattern: sticky(source), act: () => null });
const words = (states: readonly State[], table: Readonly<Record<string, TokenKind>>): LexRule[] =>
  Object.entries(table).map(([word, kind]) => literal(states, word, kind));
const including = (source: string, state: State, trailing: string): LexRule => ({
  states: ['INITIAL'], pattern: sticky(source), trailing: sticky(trailing), act: (lexer) => { lexer.push(state); return null; },
});

const RULES: readonly LexRule[] = [
  skipping(BLANK_STATES, '[ \\t]+'),
  { states: ['INCLUDE', 'INCLUDE_EXISTS', 'ABI_MODE'], pattern: sticky(`<(?:[^"\\>\\t\\r\\n]+|${QUOTED_ID})>|${QUOTED_ID}|${INC_ID}+`), act: (lexer, text) => lexer.filename(text) },
  pushing(CONDITION_STATES, '(?:peer|xattrs)', 'EXTCONDLIST_MODE', 'TOK_CONDLISTID', '[ \\t]*=[ \\t]*\\('),
  pushing(CONDITION_STATES, VARIABLE_NAME, 'EXTCOND_MODE', 'TOK_CONDID', '[ \\t]*='),
  pushing(CONDITION_STATES, VARIABLE_NAME, 'EXTCOND_MODE', 'TOK_CONDID', '[ \\t]+in[ \\t]*\\('),
  popping(['SUB_ID', 'SUB_ID_WS'], `${ID}+|${QUOTED_ID}`, 'TOK_ID'),
  popping(['SUB_VALUE'], `${ID}+|${QUOTED_ID}`, 'TOK_VALUE'),
  popping(['LIST_VAL_MODE'], '\\)', 'TOK_CLOSEPAREN'),
  skipping(['LIST_VAL_MODE', 'LIST_COND_MODE'], ','),
  naming(['LIST_VAL_MODE'], `${LIST_VALUE_ID}|${QUOTED_ID}`, 'TOK_VALUE'),
  beginning(['EXTCOND_MODE'], '=[ \\t]*', 'SUB_VALUE', 'TOK_EQUALS', '[^( \\t\\n]'),
  literal(['EXTCOND_MODE', 'EXTCONDLIST_MODE'], '=', 'TOK_EQUALS'),
  beginning(['EXTCOND_MODE'], '\\(', 'LIST_VAL_MODE', 'TOK_OPENPAREN'),
  literal(['EXTCOND_MODE'], 'in', 'TOK_IN'),
  popping(['LIST_COND_VAL'], `${LIST_VALUE_ID}|${QUOTED_LIST_VALUE_ID}`, 'TOK_VALUE'),
  { states: ['LIST_COND_PAREN_VAL'], pattern: sticky('\\)'), act: (lexer) => { lexer.pop(); return null; } },
  naming(['LIST_COND_PAREN_VAL'], `${LIST_VALUE_ID}|${QUOTED_LIST_VALUE_ID}`, 'TOK_VALUE'),
  popping(['LIST_COND_MODE'], '\\)', 'TOK_CLOSEPAREN'),
  naming(['LIST_COND_MODE'], '[^ \\t\\n"!,=)]+', 'TOK_CONDID'),
  pushing(['LIST_COND_MODE'], '=[ \\t]*\\(', 'LIST_COND_PAREN_VAL', 'TOK_EQUALS'),
  pushing(['LIST_COND_MODE'], '=', 'LIST_COND_VAL', 'TOK_EQUALS'),
  beginning(['EXTCONDLIST_MODE'], '\\(', 'LIST_COND_MODE', 'TOK_OPENPAREN'),
  naming(['ASSIGN_MODE'], `${ID}+|${QUOTED_ID}`, 'TOK_VALUE'),
  { states: ['ASSIGN_MODE'], pattern: sticky(','), act: (lexer) => lexer.fail('Variable declarations do not accept trailing commas') },
  skipping(['ASSIGN_MODE'], '\\\\\\n'),
  { states: ['ASSIGN_MODE'], pattern: sticky('\\r?\\n'), act: (lexer) => { lexer.pop(); return null; } },
  naming(['NETWORK_MODE'], `${ID}+`, 'TOK_ID'),
  ...words(['CHANGE_PROFILE_MODE'], { safe: 'TOK_SAFE', unsafe: 'TOK_UNSAFE' }),
  pushing(['CHANGE_PROFILE_MODE'], '->', 'SUB_ID_WS', 'TOK_ARROW'),
  naming(['CHANGE_PROFILE_MODE'], `${ID}+|${QUOTED_ID}`, 'TOK_ID'),
  naming(['RLIMIT_MODE'], '-?[0-9]+', 'TOK_VALUE'),
  { states: ['RLIMIT_MODE'], pattern: sticky('[A-Za-z_]+'), act: (_lexer, text) => ({ kind: text === 'infinity' ? 'TOK_VALUE' : 'TOK_ID', text }) },
  literal(['RLIMIT_MODE'], '<=', 'TOK_LE'),
  ...words(['UNIX_MODE'], {
    create: 'TOK_CREATE', listen: 'TOK_LISTEN', accept: 'TOK_ACCEPT', connect: 'TOK_CONNECT', getattr: 'TOK_GETATTR', setattr: 'TOK_SETATTR',
    getopt: 'TOK_GETOPT', setopt: 'TOK_SETOPT', shutdown: 'TOK_SHUTDOWN',
  }),
  ...words(['DBUS_MODE', 'UNIX_MODE'], { bind: 'TOK_BIND' }),
  ...words(['DBUS_MODE'], { eavesdrop: 'TOK_EAVESDROP' }),
  ...words(['DBUS_MODE', 'SIGNAL_MODE', 'UNIX_MODE'], { send: 'TOK_SEND', receive: 'TOK_RECEIVE' }),
  ...words(['PTRACE_MODE'], { trace: 'TOK_TRACE', readby: 'TOK_READBY', tracedby: 'TOK_TRACEDBY' }),
  ...words(IPC_STATES, { read: 'TOK_READ', write: 'TOK_WRITE' }),
  pushing(IPC_STATES, '\\(', 'LIST_VAL_MODE', 'TOK_OPENPAREN'),
  naming(IPC_STATES, '(?:rw|wr|r|w)', 'TOK_MODE', '[\\s,]'),
  literal(['MOUNT_MODE'], '->', 'TOK_ARROW'),
  naming(['MOUNT_MODE', ...IPC_STATES], `${IDS_NOEQ}|${LABEL}|${QUOTED_ID}`, 'TOK_ID'),
  including('#include[ \\t]+if[ \\t]+exists', 'INCLUDE_EXISTS', '[ \\t].*\\r?\\n'),
  including('include[ \\t]+if[ \\t]+exists', 'INCLUDE_EXISTS', '[ \\t]'),
  including('#include', 'INCLUDE', '.*\\r?\\n'),
  including('include', 'INCLUDE', '[ \\t]'),
  skipping(['INITIAL'], '#.*\\r?\\n'),
  pushing(['INITIAL'], '\\^', 'SUB_ID', 'TOK_CARET'),
  pushing(['INITIAL'], '->', 'SUB_ID_WS', 'TOK_ARROW'),
  pushing(['INITIAL'], '=', 'ASSIGN_MODE', 'TOK_EQUALS'),
  pushing(['INITIAL'], '\\+=', 'ASSIGN_MODE', 'TOK_ADD_ASSIGN'),
  { states: ['INITIAL'], pattern: sticky(SET_VARIABLE), act: (_lexer, text) => ({ kind: 'TOK_SET_VAR', text }) },
  { states: ['INITIAL'], pattern: sticky(`\\$(?:\\{${VARIABLE_NAME}\\}|${VARIABLE_NAME})`), act: (_lexer, text) => ({ kind: 'TOK_BOOL_VAR', text }) },
  literal(['INITIAL'], '{', 'TOK_OPEN'),
  literal(['INITIAL'], '}', 'TOK_CLOSE'),
  naming(['INITIAL'], `${LABEL}|${QUOTED_LABEL}`, 'TOK_ID'),
  { states: ['INITIAL'], pattern: sticky(MODES), trailing: sticky('[\\s,]'), act: (_lexer, text) => ({ kind: 'TOK_MODE', text }) },
  pushing(['INITIAL'], 'hat[ \\t]*', 'SUB_ID', 'TOK_HAT'),
  pushing(['INITIAL'], 'profile[ \\t]*', 'SUB_ID', 'TOK_PROFILE'),
  literal(['INITIAL'], ':', 'TOK_COLON'),
  pushing(['INITIAL'], '\\(', 'LIST_VAL_MODE', 'TOK_OPENPAREN'),
  {
    states: ['INITIAL'], pattern: sticky(VARIABLE_NAME), act: (lexer, text) => {
      const kind = KEYWORDS[text];
      if (kind === undefined) return { kind: 'TOK_ID', text };
      lexer.push(KEYWORD_STATES[kind] ?? 'INITIAL');
      return { kind, text };
    },
  },
  { states: RULE_STATES, pattern: sticky(','), act: (lexer, text) => { lexer.endOfRule(); return { kind: 'TOK_END_OF_RULE', text }; } },
  skipping(NEWLINE_STATES, '\\r?\\n'),
  {
    states: [...BLANK_STATES, 'SUB_ID', 'SUB_VALUE'], pattern: sticky('[^]'), act: (lexer, text) => (
      lexer.fail(`Lexer found unexpected character: '${text}' (0x${text.charCodeAt(0).toString(16)}) in state: ${lexer.state}`)),
  },
];

const RULES_BY_STATE = new Map<State, readonly LexRule[]>();

function rulesOf(state: State): readonly LexRule[] {
  const known = RULES_BY_STATE.get(state);
  if (known !== undefined) return known;
  const made = RULES.filter(({ states }) => states.includes(state));
  RULES_BY_STATE.set(state, made);
  return made;
}

function matched(pattern: RegExp, text: string, position: number): string | null {
  pattern.lastIndex = position;
  return pattern.exec(text)?.[0] ?? null;
}

const lineBreaks = (text: string): number => text.split('\n').length - 1;

export class PolicyLexer {
  state: State = 'INITIAL';
  private readonly stack: State[] = [];
  private readonly buffers: Buffer[] = [];
  private included = new Set<string>();
  private last: Pick<Buffer, 'path' | 'line'>;

  constructor(text: string, path: string | null, private readonly source: PolicySource) {
    this.buffers.push({ path, text, position: 0, line: 1 });
    this.last = { path, line: 1 };
  }

  push(state: State): void {
    this.stack.push(this.state);
    this.state = state;
  }

  pop(): void { this.state = this.stack.pop() ?? 'INITIAL'; }

  begin(state: State): void { this.state = state; }

  endOfRule(): void { if (this.state !== 'INITIAL') this.pop(); }

  enterBlock(): Set<string> {
    const outer = this.included;
    this.included = new Set();
    return outer;
  }

  leaveBlock(outer: Set<string>): void { this.included = outer; }

  place(): { readonly path: string | null; readonly line: number } {
    const { path, line } = this.buffers[this.buffers.length - 1] ?? this.last;
    return { path, line };
  }

  fail(reason: string): never {
    const { path, line } = this.place();
    throw new PolicySyntaxError(reason, path, line);
  }

  filename(text: string): Token | null {
    const searched = text.startsWith('<');
    const inner = searched ? text.slice(1, -1).trim() : text.trim();
    const name = unquoted(inner);
    if (this.state === 'ABI_MODE') return { kind: searched ? 'TOK_ID' : 'TOK_VALUE', text: name };
    const optional = this.state === 'INCLUDE_EXISTS';
    this.pop();
    const files = this.source.open(name, searched);
    if (files === null) {
      if (optional) return null;
      return this.fail(`Could not open '${this.source.describe(name, searched)}'`);
    }
    for (const { path, content } of files) {
      if (this.included.has(path)) continue;
      this.included.add(path);
      this.buffers.push({ path, text: content, position: 0, line: 1 });
    }
    return null;
  }

  next(): Token {
    for (;;) {
      const buffer = this.buffers[this.buffers.length - 1];
      if (buffer === undefined) return { kind: 'end of file', text: '' };
      if (buffer.position >= buffer.text.length) {
        this.last = { path: buffer.path, line: buffer.line };
        this.buffers.pop();
        continue;
      }
      const token = this.scan(buffer);
      if (token !== null) return token;
    }
  }

  private scan(buffer: Buffer): Token | null {
    let best: { rule: LexRule; text: string; reach: number } | null = null;
    for (const rule of rulesOf(this.state)) {
      const text = matched(rule.pattern, buffer.text, buffer.position);
      if (text === null || text === '') continue;
      const beyond = rule.trailing === undefined ? '' : matched(rule.trailing, buffer.text, buffer.position + text.length);
      if (beyond === null) continue;
      const reach = text.length + beyond.length;
      if (best === null || reach > best.reach) best = { rule, text, reach };
    }
    if (best === null) return this.fail('flex scanner jammed');
    buffer.position += best.text.length;
    const token = best.rule.act(this, best.text);
    buffer.line += lineBreaks(best.text);
    return token;
  }
}
