import { signalNumber } from './SignalNames';
import { capabilityNumber } from '../systemd/CapabilityNumber';
import { NETWORK_FAMILIES, socketTypeOf } from './SocketFamilies';
import { parseFileMode, type ParsedFileMode } from './FileMode';
import { PolicyLexer, type PolicySource, type Token, type TokenKind } from './PolicyLexer';
import type {
  Condition, ExecTransition, FilePermission, FileRule, MediatedClass, MediationRule, PolicyDocument, PolicyProfile, PolicyWarning, ProfileMode, ResourceLimit, RulePrefix,
} from './PolicyModel';

const MOST_EXPECTED_NAMED = 4;
const PROFILE_MODES: readonly ProfileMode[] = ['enforce', 'complain', 'kill', 'unconfined'];
const PATH_FLAGS = [
  'chroot_relative', 'namespace_relative', 'mediate_deleted', 'delegate_deleted', 'attach_disconnected', 'no_attach_disconnected', 'chroot_attach', 'chroot_no_attach',
];
const OPPOSED_FLAGS: readonly (readonly [string, string])[] = [
  ['chroot_relative', 'namespace_relative'], ['mediate_deleted', 'delegate_deleted'], ['attach_disconnected', 'no_attach_disconnected'], ['chroot_attach', 'chroot_no_attach'],
];
const COUNTED_LIMITS = new Set(['nofile', 'ofile', 'nproc', 'locks', 'sigpending', 'rtprio']);
const SIZED_LIMITS = new Set(['fsize', 'data', 'stack', 'core', 'rss', 'as', 'memlock', 'msgqueue']);
const TIME_UNITS: readonly (readonly [readonly string[], number])[] = [
  [['us', 'microsecond', 'microseconds'], 1e-6], [['ms', 'millisecond', 'milliseconds'], 1e-3], [['s', 'sec', 'second', 'seconds'], 1],
  [['min', 'minute', 'minutes'], 60], [['h', 'hour', 'hours'], 3600], [['d', 'day', 'days'], 86400], [['week', 'weeks'], 604800],
];
const SIZE_UNITS: readonly (readonly [string, number])[] = [['KB', 1024], ['MB', 1024 ** 2], ['GB', 1024 ** 3]];

const ACCESS_WORDS: Readonly<Record<'signal' | 'ptrace' | 'unix' | 'dbus', Readonly<Record<string, readonly string[]>>>> = {
  signal: { send: ['send'], write: ['send'], w: ['send'], receive: ['receive'], read: ['receive'], r: ['receive'], rw: ['send', 'receive'], wr: ['send', 'receive'] },
  ptrace: {
    trace: ['trace'], write: ['trace'], w: ['trace'], read: ['read'], r: ['read'], tracedby: ['tracedby'], readby: ['readby'], rw: ['trace', 'read'], wr: ['trace', 'read'],
  },
  unix: {
    create: ['create'], bind: ['bind'], listen: ['listen'], accept: ['accept'], connect: ['connect'], shutdown: ['shutdown'], getattr: ['getattr'], setattr: ['setattr'],
    getopt: ['getopt'], setopt: ['setopt'], send: ['send'], write: ['send'], w: ['send'], receive: ['receive'], read: ['receive'], r: ['receive'],
    rw: ['send', 'receive'], wr: ['send', 'receive'],
  },
  dbus: {
    bind: ['bind'], send: ['send'], write: ['send'], w: ['send'], receive: ['receive'], read: ['receive'], r: ['receive'], eavesdrop: ['eavesdrop'],
    rw: ['send', 'receive'], wr: ['send', 'receive'],
  },
};
const ACCESS_CONDITIONS: Readonly<Record<'signal' | 'ptrace' | 'unix' | 'dbus', readonly string[]>> = {
  signal: ['set', 'peer'], ptrace: ['peer'], unix: ['type', 'protocol', 'addr', 'label', 'attr', 'opt'],
  dbus: ['bus', 'name', 'label', 'path', 'interface', 'member'],
};
const ACCESS_TOKENS = new Set<TokenKind>([
  'TOK_CREATE', 'TOK_BIND', 'TOK_LISTEN', 'TOK_ACCEPT', 'TOK_CONNECT', 'TOK_SHUTDOWN', 'TOK_GETATTR', 'TOK_SETATTR', 'TOK_GETOPT', 'TOK_SETOPT', 'TOK_SEND',
  'TOK_RECEIVE', 'TOK_READ', 'TOK_WRITE', 'TOK_EAVESDROP', 'TOK_TRACE', 'TOK_TRACEDBY', 'TOK_READBY', 'TOK_MODE',
]);

const EVERY_FILE_PERMISSION: readonly FilePermission[] = ['r', 'w', 'a', 'x', 'm', 'k', 'l'];

interface OpenProfile extends PolicyProfile {
  readonly files: FileRule[];
}

const emptyBody = (): Pick<PolicyProfile, 'files' | 'capabilities' | 'network' | 'mediations' | 'limits' | 'children'> => (
  { files: [], capabilities: [], network: [], mediations: [], limits: [], children: [] });
type Body = ReturnType<typeof emptyBody>;

function mergeInto(target: Body, from: Body): void {
  target.files.push(...from.files);
  target.capabilities.push(...from.capabilities);
  target.network.push(...from.network);
  target.mediations.push(...from.mediations);
  target.limits.push(...from.limits);
  target.children.push(...from.children);
}

const variableName = (text: string): string => text.replace(/^[@$]\{?|\}$/g, '');

export interface ParseRequest {
  readonly text: string;
  readonly path: string | null;
  readonly source: PolicySource;
  readonly forceComplain: boolean;
}

export class PolicyParser {
  private readonly lexer: PolicyLexer;
  private ahead: Token | null = null;
  private readonly variables = new Map<string, string[]>();
  private readonly booleans = new Map<string, boolean>();
  private readonly aliases: { from: string; to: string }[] = [];
  private readonly warnings: PolicyWarning[] = [];
  private abi: string | null = null;
  private saidUppercase = false;

  constructor(private readonly request: ParseRequest) {
    this.lexer = new PolicyLexer(request.text, request.path, request.source);
  }

  private get token(): Token {
    this.ahead ??= this.lexer.next();
    return this.ahead;
  }

  parse(): PolicyDocument {
    this.preamble();
    const profiles: PolicyProfile[] = [];
    while (this.token.kind !== 'end of file') profiles.push(this.profile());
    return { profiles, variables: this.variables, aliases: this.aliases, abi: this.abi, warnings: this.warnings };
  }

  private fail(reason: string): never { return this.lexer.fail(reason); }

  private unexpected(expected: readonly TokenKind[] = []): never {
    const named = expected.length > 0 && expected.length <= MOST_EXPECTED_NAMED ? `, expecting ${expected.join(' or ')}` : '';
    return this.fail(`syntax error, unexpected ${this.token.kind}${named}`);
  }

  private at(...kinds: readonly TokenKind[]): boolean { return kinds.includes(this.token.kind); }

  private advance(): Token {
    const taken = this.token;
    this.ahead = null;
    return taken;
  }

  private take(...kinds: readonly TokenKind[]): Token {
    if (!this.at(...kinds)) this.unexpected(kinds);
    return this.advance();
  }

  private taken(...kinds: readonly TokenKind[]): Token | null { return this.at(...kinds) ? this.advance() : null; }

  private warn(kind: PolicyWarning['kind'], text: string): void {
    const { path, line } = this.lexer.place();
    this.warnings.push({ kind, text, file: path, line });
  }

  private preamble(): void {
    for (;;) {
      if (this.taken('TOK_ALIAS') !== null) {
        const from = this.take('TOK_ID').text;
        this.take('TOK_ARROW');
        const to = this.take('TOK_ID').text;
        this.take('TOK_END_OF_RULE');
        this.aliases.push({ from, to });
      } else if (this.at('TOK_SET_VAR')) this.assignment();
      else if (this.at('TOK_BOOL_VAR')) this.booleanAssignment();
      else if (this.at('TOK_ABI')) this.abiRule();
      else return;
    }
  }

  private assignment(): void {
    const written = this.advance().text;
    const name = variableName(written);
    const adding = this.take('TOK_EQUALS', 'TOK_ADD_ASSIGN').kind === 'TOK_ADD_ASSIGN';
    const values = [this.take('TOK_VALUE').text];
    while (this.at('TOK_VALUE')) values.push(this.advance().text);
    const present = this.variables.get(name);
    if (adding && present === undefined) this.fail(`variable ${written} was not previously declared, but is being assigned additional values`);
    if (!adding && present !== undefined) this.fail(`variable ${written} was previously declared`);
    this.variables.set(name, [...(present ?? []), ...values]);
  }

  private booleanAssignment(): void {
    const written = this.advance().text;
    this.take('TOK_EQUALS');
    const value = this.take('TOK_VALUE').text;
    if (!/^(true|false)$/i.test(value)) this.fail(`Invalid boolean assignment for (${written}): ${value} is not true or false`);
    if (this.booleans.has(variableName(written))) this.fail(`variable ${written} was previously declared`);
    this.booleans.set(variableName(written), /^true$/i.test(value));
  }

  private abiRule(): void {
    this.advance();
    const name = this.take('TOK_ID', 'TOK_VALUE');
    const searched = name.kind === 'TOK_ID';
    if (this.request.source.open(name.text, searched) === null) this.fail(`Could not open '${this.request.source.describe(name.text, searched)}'`);
    this.take('TOK_END_OF_RULE');
    this.abi = name.text;
  }

  private profile(): PolicyProfile {
    const keyword = this.taken('TOK_PROFILE', 'TOK_CARET', 'TOK_HAT');
    const profile = this.profileBase(keyword !== null && keyword.kind !== 'TOK_PROFILE');
    if (profile.name.startsWith('/')) this.warn('deprecated', 'The use of file paths as profile names is deprecated. See man apparmor.d for more information\n');
    if (!profile.name.startsWith('/') && keyword === null && profile.namespace === null) {
      this.fail("Profile names must begin with a '/', namespace or keyword 'profile' or 'hat'.");
    }
    return profile;
  }

  private profileBase(hat: boolean): OpenProfile {
    const label = this.take('TOK_ID').text;
    const attachment = this.taken('TOK_ID', 'TOK_SET_VAR')?.text ?? null;
    const attributes = this.at('TOK_CONDLISTID') ? this.conditionGroup() : null;
    const { mode, audit, flags } = this.flags();
    if (!this.at('TOK_OPEN')) this.unexpected(attributes === null && flags.length === 0 && mode === null ? [] : ['TOK_OPEN']);
    this.advance();
    const outer = this.lexer.enterBlock();
    const body = emptyBody();
    this.rules(body);
    if (this.taken('TOK_CLOSE') === null) this.unexpected();
    const stacked = label.startsWith('&');
    if (stacked) this.fail("Profile names must begin with a '/' or a namespace");
    if (attachment !== null && !attachment.startsWith('/') && !attachment.startsWith('@{')) this.fail("Profile attachment must begin with a '/' or variable.");
    if (attributes !== null && attributes.name !== 'xattrs') this.fail(`profile id: invalid conditional group ${attributes.name}=()`);
    if (hat && attributes !== null && attributes.conditions.length > 0) this.fail("hat profiles can't use xattrs matches");
    const inNamespace = /^:([^:]*):(?:\/\/)?(.*)$/.exec(label);
    this.lexer.leaveBlock(outer);
    return {
      name: inNamespace === null ? label : inNamespace[2], namespace: inNamespace?.[1] ?? null, attachment, attributes: attributes?.conditions ?? [],
      mode: this.request.forceComplain ? 'complain' : mode ?? 'enforce', audit, flags, hat, ...body,
    };
  }

  private flags(): { mode: ProfileMode | null; audit: boolean; flags: string[] } {
    if (this.at('TOK_CONDID')) {
      const name = this.advance().text;
      this.take('TOK_EQUALS');
      if (name !== 'flags') this.fail(`expected flags= got ${name}=`);
      if (!this.at('TOK_OPENPAREN')) this.unexpected(['TOK_OPENPAREN']);
    }
    if (this.taken('TOK_OPENPAREN') === null) return { mode: null, audit: false, flags: [] };
    let mode: ProfileMode | null = null;
    let audit = false;
    const flags: string[] = [];
    do {
      const flag = this.take('TOK_VALUE').text;
      if (flag === 'debug') this.fail("Profile flag 'debug' is no longer valid.");
      const named = PROFILE_MODES.find((known) => known === flag);
      if (named !== undefined) {
        if (mode !== null && mode !== named) this.fail(`Profile flag '${mode}' conflicts with '${named}'`);
        mode = named;
      } else if (flag === 'audit') audit = true;
      else if (PATH_FLAGS.includes(flag)) flags.push(flag);
      else this.fail(`Invalid profile flag: ${flag}.`);
      const opposed = OPPOSED_FLAGS.find(([a, b]) => flags.includes(a) && flags.includes(b));
      if (opposed !== undefined) this.fail(`Profile flag ${opposed[0]} conflicts with ${opposed[1]}`);
    } while (!this.at('TOK_CLOSEPAREN'));
    this.advance();
    return { mode, audit, flags };
  }

  private rules(body: Body): void {
    while (!this.at('TOK_CLOSE', 'end of file')) {
      if (this.at('TOK_ABI')) this.abiRule();
      else if (this.at('TOK_CARET', 'TOK_HAT', 'TOK_PROFILE')) body.children.push(this.profileBase(this.advance().kind !== 'TOK_PROFILE'));
      else if (this.at('TOK_IF')) this.conditional(body);
      else if (this.at('TOK_SET')) body.limits.push(this.limit());
      else this.prefixedRule(body);
    }
  }

  private conditional(body: Body): void {
    this.advance();
    const holds = this.expression();
    const chosen = emptyBody();
    this.block(chosen);
    if (holds) mergeInto(body, chosen);
    if (this.taken('TOK_ELSE') === null) return;
    const other = emptyBody();
    if (this.at('TOK_IF')) this.conditional(other);
    else this.block(other);
    if (!holds) mergeInto(body, other);
  }

  private block(body: Body): void {
    this.take('TOK_OPEN');
    this.rules(body);
    if (this.taken('TOK_CLOSE') === null) this.unexpected();
  }

  private expression(): boolean {
    if (this.taken('TOK_NOT') !== null) return !this.expression();
    if (this.taken('TOK_DEFINED') !== null) {
      const name = this.take('TOK_SET_VAR', 'TOK_BOOL_VAR');
      return (name.kind === 'TOK_SET_VAR' ? this.variables : this.booleans).has(variableName(name.text));
    }
    const { text } = this.take('TOK_BOOL_VAR');
    return this.booleans.get(variableName(text)) ?? this.fail(`Unset boolean variable ${text} used in if-expression`);
  }

  private prefix(): RulePrefix {
    const audit = this.taken('TOK_AUDIT') !== null;
    const deny = this.taken('TOK_ALLOW', 'TOK_DENY')?.kind === 'TOK_DENY';
    const whose = this.taken('TOK_OWNER', 'TOK_OTHER');
    return { audit, deny, owner: whose === null ? 'any' : whose.kind === 'TOK_OWNER' ? 'owner' : 'other' };
  }

  private prefixedRule(body: Body): void {
    const prefix = this.prefix();
    const unowned = (what: string): void => { if (prefix.owner !== 'any') this.fail(what); };
    if (this.at('TOK_OPEN')) return this.prefixedBlock(body, prefix);
    if (this.at('TOK_NETWORK')) {
      const rule = this.networkRule(prefix);
      unowned('owner prefix not allowed');
      body.network.push(rule);
    } else if (this.at('TOK_CAPABILITY')) {
      const rule = { ...prefix, names: this.capabilityNames() };
      unowned('owner prefix not allowed on capability rules');
      body.capabilities.push(rule);
    } else if (this.at('TOK_CHANGE_PROFILE')) {
      const rule = this.changeProfile(prefix);
      unowned('owner prefix not allowed on unix rules');
      body.mediations.push(rule);
    } else if (this.at('TOK_MOUNT', 'TOK_REMOUNT', 'TOK_UMOUNT', 'TOK_PIVOTROOT')) {
      const rule = this.mountRule(prefix);
      unowned('owner prefix not allowed on mount rules');
      body.mediations.push(rule);
    } else if (this.at('TOK_SIGNAL', 'TOK_PTRACE', 'TOK_UNIX', 'TOK_DBUS')) {
      const rule = this.accessRule(prefix);
      unowned(`owner prefix not allowed on ${rule.kind} rules`);
      body.mediations.push(rule);
    } else body.files.push(this.checkedExec(prefix, this.fileRule(prefix)));
  }

  private prefixedBlock(body: Body, prefix: RulePrefix): void {
    const inner = emptyBody();
    this.block(inner);
    if (prefix.deny) this.fail('deny prefix not allowed');
    mergeInto(body, {
      ...inner,
      files: inner.files.map((rule) => ({ ...rule, audit: rule.audit || prefix.audit, owner: prefix.owner === 'any' ? rule.owner : prefix.owner })),
    });
  }

  private checkedExec(prefix: RulePrefix, rule: FileRule): FileRule {
    if (!rule.permissions.has('x')) return rule;
    if (prefix.deny && rule.exec !== null) this.fail("Invalid mode, in deny rules 'x' must not be preceded by exec qualifier 'i', 'p', or 'u'");
    if (!prefix.deny && rule.exec === null) this.fail("Invalid mode, 'x' must be preceded by exec qualifier 'i', 'p', 'c', or 'u'");
    return rule;
  }

  private fileMode(text: string): ParsedFileMode {
    return parseFileMode(text, (reason) => this.fail(reason), (code, detail) => {
      if (code === 'dangerous') this.warn('dangerous', detail);
      else if (!this.saidUppercase) {
        this.saidUppercase = true;
        this.warn('deprecated', 'Uppercase qualifiers "RWLIMX" are deprecated, please convert to lowercase\nSee the apparmor.d(5) manpage for details.\n');
      }
    });
  }

  private fileRule(prefix: RulePrefix): FileRule {
    if (this.taken('TOK_LINK') !== null) {
      this.taken('TOK_SUBSET', 'TOK_LE');
      const path = this.take('TOK_ID', 'TOK_SET_VAR').text;
      this.take('TOK_ARROW');
      const linkTarget = this.take('TOK_ID', 'TOK_SET_VAR').text;
      this.take('TOK_END_OF_RULE');
      return { ...prefix, path, permissions: new Set<FilePermission>(['l']), exec: null, linkTarget };
    }
    if (this.taken('TOK_FILE') !== null && this.taken('TOK_END_OF_RULE') !== null) {
      return { ...prefix, path: '/{**,}', permissions: new Set(EVERY_FILE_PERMISSION), exec: { steps: ['inherit'], unsafe: false, target: null }, linkTarget: null };
    }
    const qualifier = this.taken('TOK_SAFE', 'TOK_UNSAFE');
    const rule = this.at('TOK_MODE') ? this.leadingMode(prefix) : this.trailingMode(prefix);
    if (qualifier === null) return rule;
    if (!rule.permissions.has('x')) this.fail('unsafe rule missing exec permissions');
    return rule.exec === null ? rule : { ...rule, exec: { ...rule.exec, unsafe: qualifier.kind === 'TOK_UNSAFE' } };
  }

  private trailingMode(prefix: RulePrefix): FileRule {
    if (!this.at('TOK_ID', 'TOK_SET_VAR')) this.unexpected();
    const path = this.advance().text;
    const mode = this.fileMode(this.take('TOK_MODE').text);
    if (this.at('TOK_ID', 'TOK_SET_VAR')) this.fail(`missing an end of line character? (entry: ${path})`);
    const target = this.taken('TOK_ARROW') === null ? null : this.take('TOK_ID', 'TOK_SET_VAR').text;
    if (!this.at('TOK_END_OF_RULE')) this.unexpected(target === null ? [] : ['TOK_END_OF_RULE']);
    this.advance();
    return { ...prefix, path, permissions: mode.permissions, exec: this.transition(mode, target), linkTarget: null };
  }

  private leadingMode(prefix: RulePrefix): FileRule {
    const mode = this.fileMode(this.advance().text);
    const subset = this.taken('TOK_SUBSET', 'TOK_LE') !== null;
    const path = this.take('TOK_ID', 'TOK_SET_VAR').text;
    const target = this.taken('TOK_ARROW') === null ? null : this.take('TOK_ID', 'TOK_SET_VAR').text;
    this.take(...(target === null ? ['TOK_END_OF_RULE', 'TOK_ARROW'] as const : ['TOK_END_OF_RULE'] as const));
    const links = mode.permissions.has('l');
    if (subset && (mode.permissions.size > 1 || !links)) this.fail('subset can only be used with link rules.');
    if (target !== null && links && mode.permissions.has('x')) this.fail('link and exec perms conflict on a file rule using ->');
    if (target !== null && links && target.startsWith(':')) this.fail('link perms are not allowed on a named profile transition.\n');
    return { ...prefix, path, permissions: mode.permissions, exec: this.transition(mode, links ? null : target), linkTarget: links ? target : null };
  }

  private transition({ exec, permissions }: ParsedFileMode, target: string | null): ExecTransition | null {
    if (exec !== null) return { ...exec, target };
    return permissions.has('x') && target !== null ? { steps: ['profile'], unsafe: true, target } : null;
  }

  private networkRule(prefix: RulePrefix): PolicyProfile['network'][number] {
    this.advance();
    const [first = null, second = null] = [this.taken('TOK_ID')?.text, this.taken('TOK_ID')?.text];
    if (!this.at('TOK_END_OF_RULE')) this.unexpected(second === null ? ['TOK_ID', 'TOK_END_OF_RULE'].reverse() as TokenKind[] : ['TOK_END_OF_RULE']);
    this.advance();
    if (first === null) return { ...prefix, family: null, type: null };
    if (NETWORK_FAMILIES.includes(first)) {
      const type = second === null ? null : socketTypeOf(first, second);
      if (type === undefined) this.fail('Invalid network entry.');
      return { ...prefix, family: first, type };
    }
    const type = second === null ? socketTypeOf(null, first) : undefined;
    if (type === undefined) this.fail('Invalid network entry.');
    return { ...prefix, family: null, type };
  }

  private capabilityNames(): string[] {
    this.advance();
    const names: string[] = [];
    while (this.at('TOK_ID')) {
      const name = this.advance().text;
      if (capabilityNumber(`cap_${name}`) === null) this.fail(`Invalid capability ${name}.`);
      names.push(name);
    }
    this.take('TOK_ID', 'TOK_END_OF_RULE');
    return names;
  }

  private changeProfile(prefix: RulePrefix): MediationRule {
    this.advance();
    const qualifier = this.taken('TOK_SAFE', 'TOK_UNSAFE');
    const subject = this.taken('TOK_ID')?.text ?? null;
    const target = this.taken('TOK_ARROW') === null ? null : this.take('TOK_ID', 'TOK_SET_VAR').text;
    if (this.taken('TOK_END_OF_RULE') === null) this.unexpected(target === null ? [] : ['TOK_END_OF_RULE']);
    if (subject === null && qualifier !== null) this.fail('Exec condition is required when unsafe or safe keywords are present');
    if (subject !== null && !subject.startsWith('/') && !subject.startsWith('@{')) this.fail("Exec condition must begin with '/'.");
    return { ...prefix, kind: 'change_profile', accesses: [], conditions: [], peer: [], subject, target: target ?? '**' };
  }

  private mountRule(prefix: RulePrefix): MediationRule {
    const kinds: Partial<Record<TokenKind, MediatedClass>> = { TOK_MOUNT: 'mount', TOK_REMOUNT: 'remount', TOK_UMOUNT: 'umount', TOK_PIVOTROOT: 'pivot_root' };
    const kind = kinds[this.advance().kind] ?? 'mount';
    const conditions = this.conditions();
    const subject = this.taken('TOK_ID')?.text ?? null;
    let target: string | null = null;
    if (this.at('TOK_ARROW') && (kind === 'mount' || kind === 'pivot_root')) {
      this.advance();
      if (kind === 'mount') conditions.push(...this.conditions());
      target = this.take('TOK_ID').text;
    }
    if (this.taken('TOK_END_OF_RULE') === null) this.unexpected();
    return { ...prefix, kind, accesses: [], conditions, peer: [], subject, target };
  }

  private conditions(): Condition[] {
    const found: Condition[] = [];
    while (this.at('TOK_CONDID')) {
      const name = this.advance().text;
      if (this.taken('TOK_EQUALS', 'TOK_IN') === null) {
        found.push({ name, values: [] });
        continue;
      }
      if (this.taken('TOK_OPENPAREN') === null) {
        found.push({ name, values: [this.take('TOK_VALUE').text] });
        continue;
      }
      const values = [this.take('TOK_VALUE').text];
      while (this.at('TOK_VALUE')) values.push(this.advance().text);
      this.take('TOK_VALUE', 'TOK_CLOSEPAREN');
      found.push({ name, values });
    }
    return found;
  }

  private conditionGroup(): { name: string; conditions: Condition[] } {
    const name = this.advance().text;
    this.take('TOK_EQUALS');
    this.take('TOK_OPENPAREN');
    const conditions: Condition[] = [];
    while (this.at('TOK_CONDID')) {
      const condition = this.advance().text;
      const values: string[] = [];
      if (this.taken('TOK_EQUALS') !== null) {
        values.push(this.take('TOK_VALUE').text);
        while (this.at('TOK_VALUE')) values.push(this.advance().text);
      }
      conditions.push({ name: condition, values });
    }
    this.take('TOK_CONDID', 'TOK_CLOSEPAREN');
    return { name, conditions };
  }

  private accessRule(prefix: RulePrefix): MediationRule {
    const kind = this.advance().text as 'signal' | 'ptrace' | 'unix' | 'dbus';
    const accesses: string[] = [];
    const word = (): void => {
      const { text } = this.advance();
      const meant = ACCESS_WORDS[kind][text];
      if (meant === undefined) this.fail(`Internal: unexpected ${kind === 'dbus' ? 'DBus' : kind === 'unix' ? 'net' : kind} mode character '${text[0]}' in input`);
      accesses.push(...meant);
    };
    if (this.taken('TOK_OPENPAREN') !== null) {
      while (this.at('TOK_VALUE')) word();
      this.take('TOK_VALUE', 'TOK_CLOSEPAREN');
    } else if (this.token.kind !== 'TOK_OPENPAREN' && ACCESS_TOKENS.has(this.token.kind)) word();
    const conditions = this.conditions();
    const group = this.at('TOK_CONDLISTID') ? this.conditionGroup() : null;
    if (this.taken('TOK_END_OF_RULE') === null) this.unexpected();
    if (group !== null && group.name !== 'peer') this.fail(`${kind} rule: invalid conditional group ${group.name}=()`);
    this.checkConditions(kind, conditions);
    if (kind === 'signal') this.checkSignals(conditions);
    return { ...prefix, kind, accesses: [...new Set(accesses)], conditions, peer: group?.conditions ?? [], subject: null, target: null };
  }

  private checkConditions(kind: 'signal' | 'ptrace' | 'unix' | 'dbus', conditions: readonly Condition[]): void {
    const strange = conditions.find(({ name }) => !ACCESS_CONDITIONS[kind].includes(name));
    if (strange === undefined) return;
    if (kind === 'dbus') this.fail(`invalid dbus conditional "${strange.name}"\n`);
    if (kind === 'unix') this.fail(`unix rule: invalid conditional '${strange.name}'\n`);
    this.fail(`invalid ${kind} rule conditional "${strange.name}"\n`);
  }

  private checkSignals(conditions: readonly Condition[]): void {
    for (const name of conditions.filter((condition) => condition.name === 'set').flatMap(({ values }) => values)) {
      if (signalNumber(name) === null) this.fail(`unknown signal "${name}"\n`);
    }
  }

  private limit(): ResourceLimit {
    this.advance();
    this.take('TOK_RLIMIT');
    const resource = this.take('TOK_ID').text;
    this.take('TOK_LE');
    const value = this.take('TOK_VALUE').text;
    const unit = this.taken('TOK_ID')?.text ?? null;
    this.take(...(unit === null ? ['TOK_ID', 'TOK_END_OF_RULE'] as const : ['TOK_END_OF_RULE'] as const));
    return { resource: resource === 'ofile' ? 'nofile' : resource, value: this.limitValue(resource, value, unit) };
  }

  private limitValue(resource: string, value: string, unit: string | null): number {
    const invalid = (): never => this.fail(`RLIMIT '${resource}' invalid value ${value} ${unit ?? ''}\n`);
    const known = COUNTED_LIMITS.has(resource) || SIZED_LIMITS.has(resource) || ['cpu', 'rttime', 'nice'].includes(resource);
    if (!known) this.fail(`INVALID RLIMIT '${resource}'\n`);
    if (value === 'infinity') return Number.POSITIVE_INFINITY;
    const count = Number(value);
    if (resource === 'nice') {
      if (unit !== null) invalid();
      if (count < -20 || count > 19) this.fail(`RLIMIT '${resource}' out of range (-20 .. 19) ${count}\n`);
      return count + 20;
    }
    if (resource === 'cpu' || resource === 'rttime') {
      if (unit === null) {
        this.warn('missing', `RLIMIT '${resource}' no units specified using default units of ${resource === 'cpu' ? 'seconds' : 'microseconds'}\n`);
        return resource === 'cpu' ? count : count * 1e-6;
      }
      const factor = TIME_UNITS.find(([names]) => names.includes(unit))?.[1];
      if (count < 0 || factor === undefined) this.fail(resource === 'cpu' ? `RLIMIT '${resource}' invalid value ${value}\n` : `RLIMIT '${resource}' invalid value ${value} ${unit}\n`);
      if (resource === 'cpu' && count * factor < 1) this.fail(`RLIMIT '${resource} ${value}' < minimum value of 1s\n`);
      return count * factor;
    }
    if (count < 0 || (COUNTED_LIMITS.has(resource) && unit !== null)) invalid();
    if (unit === null) return count;
    return count * (SIZE_UNITS.find(([name]) => name.startsWith(unit))?.[1] ?? invalid());
  }
}
