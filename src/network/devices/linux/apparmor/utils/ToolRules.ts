import { PatternError, compilePattern } from '../PathPattern';
import { PolicyParser } from '../PolicyParser';
import type { Condition, ExecTransition, FilePermission, PolicyProfile } from '../PolicyModel';
import type { SeverityDatabase } from './Severity';

export class ProfileToolError extends Error {}

export const RULE_TYPES = ['abi', 'inc_ie', 'capability', 'change_profile', 'dbus', 'file', 'network', 'ptrace', 'rlimit', 'signal'] as const;
export type RuleType = (typeof RULE_TYPES)[number];
export type RawRuleType = 'mount' | 'pivot_root' | 'unix' | 'alias' | 'variable';

export type Heading = readonly [label: string, value: string];
export type Severity = number | 'unknown' | null;

const indentation = (depth: number): string => '  '.repeat(depth);
export const quotedIfNeeded = (text: string): string => (text.includes(' ') ? `"${text}"` : text);
const byCode = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const listed = (values: Iterable<string>): string => [...values].sort(byCode).join(' ');
const covers = (own: ReadonlySet<string> | null, other: ReadonlySet<string> | null): boolean => own === null || (other !== null && [...other].every((item) => own.has(item)));
const sameSet = (a: ReadonlySet<string> | null, b: ReadonlySet<string> | null): boolean => covers(a, b) && covers(b, a);

const PLAIN_PATH = /^[0-9a-zA-Z/._-]+$/;
const ESCAPED = /[\\?*[\]{}"!]/g;

export class Glob {
  private compiled: RegExp | null | undefined;

  private constructor(readonly text: string, private readonly logged: string | null) {}

  static written(text: string): Glob { return new Glob(text, null); }

  static fromLog(text: string): Glob { return new Glob(text.replace(ESCAPED, '\\$&'), text); }

  static path(text: string): Glob {
    if (!text.startsWith('/') && !text.startsWith('@{')) throw new ProfileToolError(`Path doesn't start with / or variable: ${text}`);
    return new Glob(text, null);
  }

  matchesText(text: string): boolean {
    if (this.compiled === undefined) {
      try {
        this.compiled = this.text.includes('@{') ? null : new RegExp(`^(?:${compilePattern(this.text).source})$`);
      } catch (error) {
        if (!(error instanceof PatternError)) throw error;
        this.compiled = null;
      }
    }
    return this.compiled?.test(text) === true;
  }

  matches(other: Glob): boolean {
    if (other.logged !== null) return this.matchesText(other.logged);
    return PLAIN_PATH.test(other.text) ? this.matchesText(other.text) : this.equals(other);
  }

  equals(other: Glob): boolean { return this.text === other.text; }

  globbed(): Glob {
    const path = this.text;
    if (path.endsWith('/')) {
      if (path.endsWith('/**/') || path.endsWith('/*/')) return Glob.written(path.replace(/\/[^/]+\/\*{1,2}\/$/, '/**/'));
      if (/\/[^/]+\*\*[^/]*\/$/.test(path)) return Glob.written(path.replace(/\/[^/]+\*\*[^/]*\/$/, '/**/'));
      if (/\/\*\*[^/]+\/$/.test(path)) return Glob.written(path.replace(/\/\*\*[^/]+\/$/, '/**/'));
      return Glob.written(path.replace(/\/[^/]+\/$/, '/*/'));
    }
    if (path.endsWith('/**') || path.endsWith('/*')) return Glob.written(path.replace(/\/[^/]+\/\*{1,2}$/, '/**'));
    if (/\/[^/]*\*\*[^/]+$/.test(path)) return Glob.written(path.replace(/\/[^/]*\*\*[^/]+$/, '/**'));
    if (/\/[^/]+\*\*$/.test(path)) return Glob.written(path.replace(/\/[^/]+\*\*$/, '/**'));
    return Glob.written(path.replace(/\/[^/]+$/, '/*'));
  }

  globbedKeepingExtension(): Glob {
    const path = this.text;
    const starred = /\/\*{1,2}(\.[^/]+)$/.exec(path);
    if (starred !== null) return Glob.written(path.replace(/\/[^/]+\/\*{1,2}\.[^/]+$/, `/**${starred[1]}`));
    const prefixed = /\/[^/]+\*\*[^/]*(\.[^/]+)$/.exec(path);
    if (prefixed !== null) return Glob.written(path.replace(/\/[^/]+\*\*[^/]*\.[^/]+$/, `/**${prefixed[1]}`));
    const suffixed = /\/\*\*[^/]+(\.[^/]+)$/.exec(path);
    if (suffixed !== null) return Glob.written(path.replace(/\/\*\*[^/]+\.[^/]+$/, `/**${suffixed[1]}`));
    const extension = /(\.[^/]+)$/.exec(path);
    return extension === null ? this : Glob.written(path.replace(/\/[^/]+(\.[^/]+)$/, `/*${extension[1]}`));
  }
}

const globCovers = (own: Glob | null, other: Glob | null): boolean => own === null || (other !== null && own.matches(other));
const sameGlob = (a: Glob | null, b: Glob | null): boolean => (a === null || b === null ? a === b : a.equals(b));

export interface Modifiers {
  readonly audit?: boolean;
  readonly deny?: boolean;
  readonly allowKeyword?: boolean;
  readonly comment?: string;
}

export abstract class ToolRule {
  abstract readonly type: RuleType | RawRuleType;
  audit: boolean;
  deny: boolean;
  readonly allowKeyword: boolean;
  readonly comment: string;
  raw: string | null = null;

  constructor({ audit = false, deny = false, allowKeyword = false, comment = '' }: Modifiers = {}) {
    this.audit = audit;
    this.deny = deny;
    this.allowKeyword = allowKeyword;
    this.comment = comment;
  }

  protected abstract body(): string;
  protected abstract coversDetails(other: this): boolean;
  protected abstract sameDetails(other: this): boolean;
  protected abstract details(): readonly Heading[];

  severity(_database: SeverityDatabase): Severity { return null; }

  protected modifiers(): string { return `${this.audit ? 'audit ' : ''}${this.deny ? 'deny ' : this.allowKeyword ? 'allow ' : ''}`; }

  clean(depth = 0): string { return `${indentation(depth)}${this.modifiers()}${this.body()},${this.comment}`; }

  written(): string { return this.raw ?? this.clean(); }

  covers(other: ToolRule, checkAllowDeny = true): boolean {
    if (other.constructor !== this.constructor || other.type !== this.type) return false;
    if (checkAllowDeny && this.deny !== other.deny) return false;
    if (other.deny && !this.deny) return false;
    if (other.audit && !this.audit) return false;
    return this.coversDetails(other as this);
  }

  same(other: ToolRule): boolean {
    return other.constructor === this.constructor && other.type === this.type && this.audit === other.audit && this.deny === other.deny && this.sameDetails(other as this);
  }

  headings(): Heading[] {
    const qualifiers = [...(this.audit ? ['audit'] : []), ...(this.deny ? ['deny'] : this.allowKeyword ? ['allow'] : [])];
    return [...(qualifiers.length > 0 ? [['Qualifier', qualifiers.join(' ')] as const] : []), ...this.details()];
  }
}

const PERMISSION_ORDER: readonly FilePermission[] = ['m', 'r', 'w', 'a', 'l', 'k'];

export type ExecMode = 'any' | string;

const LETTERS: Readonly<Record<ExecTransition['steps'][number], string>> = { inherit: 'i', unconfined: 'u', profile: 'p', child: 'c' };

function execModeOf({ steps, unsafe }: ExecTransition): string {
  const [first, fallback] = steps;
  const letter = LETTERS[first];
  const base = unsafe || first === 'inherit' ? letter : letter.toUpperCase();
  if (fallback === undefined) return `${base}x`;
  return `${base}${fallback === 'unconfined' && !unsafe ? 'U' : LETTERS[fallback]}x`;
}

export interface GrantedPermissions {
  readonly all: ReadonlySet<FilePermission>;
  readonly owner: ReadonlySet<FilePermission>;
}

export function joinedPermissions(permissions: ReadonlySet<FilePermission>, exec: string | null = null): string {
  return PERMISSION_ORDER.filter((permission) => permissions.has(permission) && !(permission === 'a' && permissions.has('w'))).join('') + (exec ?? '');
}

export interface FileRuleParts extends Modifiers {
  readonly path: Glob | null;
  readonly permissions: ReadonlySet<FilePermission> | null;
  readonly exec?: ExecMode | null;
  readonly target?: Glob | null;
  readonly owner?: boolean;
  readonly fileKeyword?: boolean;
  readonly leadingPermissions?: boolean;
}

const withAppend = (permissions: ReadonlySet<FilePermission>): ReadonlySet<FilePermission> => (permissions.has('w') ? new Set([...permissions, 'a']) : permissions);

export class FileToolRule extends ToolRule {
  readonly type = 'file';
  path: Glob | null;
  permissions: ReadonlySet<FilePermission> | null;
  exec: ExecMode | null;
  readonly target: Glob | null;
  owner: boolean;
  readonly mayBeOwned: boolean;
  readonly fileKeyword: boolean;
  readonly leadingPermissions: boolean;
  before: GrantedPermissions | null = null;

  constructor(parts: FileRuleParts) {
    super(parts);
    this.path = parts.path;
    this.permissions = parts.permissions === null ? null : new Set(parts.permissions);
    this.exec = parts.exec ?? null;
    this.target = parts.target ?? null;
    this.owner = parts.owner ?? false;
    this.mayBeOwned = this.owner;
    this.fileKeyword = parts.fileKeyword ?? false;
    this.leadingPermissions = parts.leadingPermissions ?? false;
  }

  copied(): FileToolRule { return new FileToolRule({ ...this, comment: this.comment }); }

  protected body(): string {
    const owner = this.owner ? 'owner ' : '';
    if (this.path === null || this.permissions === null) return `${owner}file`;
    const permissions = joinedPermissions(this.permissions, this.exec);
    const path = quotedIfNeeded(this.path.text);
    const target = this.target === null ? '' : ` -> ${quotedIfNeeded(this.target.text)}`;
    return `${this.fileKeyword ? 'file ' : ''}${owner}${this.leadingPermissions ? `${permissions} ${path}` : `${path} ${permissions}`}${target}`;
  }

  protected coversDetails(other: this): boolean {
    if (!globCovers(this.path, other.path)) return false;
    if (!covers(this.permissions === null ? null : withAppend(this.permissions), other.permissions === null ? null : withAppend(other.permissions))) return false;
    if (this.exec === null && other.exec !== null) return false;
    if (other.exec !== null && other.exec !== 'any' && this.exec !== other.exec) return false;
    if ((other.exec !== null && other.exec !== 'any') || other.permissions?.has('l')) {
      if (!globCovers(this.target, other.target) || (this.target === null) !== (other.target === null)) return false;
    }
    return !this.owner || other.owner;
  }

  protected sameDetails(other: this): boolean {
    return this.owner === other.owner && sameGlob(this.path, other.path) && sameSet(this.permissions, other.permissions) && this.exec === other.exec && sameGlob(this.target, other.target);
  }

  override severity(database: SeverityDatabase): Severity {
    return this.path === null || this.permissions === null ? database.rankPath('/**', 'mrwlkix') : database.rankPath(this.path.text, joinedPermissions(this.permissions, this.exec));
  }

  protected details(): readonly Heading[] {
    const all = this.before === null ? '' : joinedPermissions(this.before.all);
    const owned = this.before === null ? '' : joinedPermissions(new Set([...this.before.owner].filter((permission) => !this.before?.all.has(permission))));
    const old = [all, owned === '' ? '' : `owner ${owned}`].filter((part) => part !== '').join(' + ');
    const mode = this.permissions === null ? 'ALL' : joinedPermissions(this.permissions, this.exec);
    return [
      ['Path', this.path?.text ?? 'ALL'], ...(old === '' ? [] : [['Old Mode', old] as const]),
      ['New Mode', `${this.owner ? 'owner ' : ''}${mode}${this.target === null ? '' : ` -> ${this.target.text}`}`],
    ];
  }
}

export class CapabilityToolRule extends ToolRule {
  readonly type = 'capability';

  constructor(readonly names: ReadonlySet<string> | null, modifiers: Modifiers = {}) { super(modifiers); }

  protected body(): string { return this.names === null ? 'capability' : `capability ${listed(this.names)}`; }
  protected coversDetails(other: this): boolean { return covers(this.names, other.names); }
  protected sameDetails(other: this): boolean { return sameSet(this.names, other.names); }
  protected details(): readonly Heading[] { return [['Capability', this.names === null ? 'ALL' : listed(this.names)]]; }

  override severity(database: SeverityDatabase): Severity {
    if (this.names === null) return database.highestCapabilityRank();
    const ranks = [...this.names].map((name) => database.rankCapability(name)).filter((rank): rank is number => typeof rank === 'number');
    return ranks.length === 0 ? 'unknown' : Math.max(...ranks);
  }
}

export class NetworkToolRule extends ToolRule {
  readonly type = 'network';

  constructor(readonly family: string | null, readonly kind: string | null, modifiers: Modifiers = {}) { super(modifiers); }

  protected body(): string { return ['network', this.family, this.kind].filter((part) => part !== null).join(' '); }
  protected coversDetails(other: this): boolean { return (this.family === null || this.family === other.family) && (this.kind === null || this.kind === other.kind); }
  protected sameDetails(other: this): boolean { return this.family === other.family && this.kind === other.kind; }
  protected details(): readonly Heading[] { return [['Network Family', this.family ?? 'ALL'], ['Socket Type', this.kind ?? 'ALL']]; }
}

const grouped = (values: ReadonlySet<string>): string => (values.size === 1 ? [...values][0] : `(${listed(values)})`);

export class SignalToolRule extends ToolRule {
  readonly type = 'signal';

  constructor(readonly accesses: ReadonlySet<string> | null, readonly signals: ReadonlySet<string> | null, readonly peer: Glob | null, modifiers: Modifiers = {}) { super(modifiers); }

  protected body(): string {
    const parts = [this.accesses === null ? '' : grouped(this.accesses), this.signals === null ? '' : `set=${grouped(this.signals)}`, this.peer === null ? '' : `peer=${quotedIfNeeded(this.peer.text)}`];
    return ['signal', ...parts.filter((part) => part !== '')].join(' ');
  }

  protected coversDetails(other: this): boolean { return covers(this.accesses, other.accesses) && covers(this.signals, other.signals) && globCovers(this.peer, other.peer); }
  protected sameDetails(other: this): boolean { return sameSet(this.accesses, other.accesses) && sameSet(this.signals, other.signals) && sameGlob(this.peer, other.peer); }

  protected details(): readonly Heading[] {
    return [['Access mode', this.accesses === null ? 'ALL' : listed(this.accesses)], ['Signal', this.signals === null ? 'ALL' : listed(this.signals)], ['Peer', this.peer?.text ?? 'ALL']];
  }
}

export class PtraceToolRule extends ToolRule {
  readonly type = 'ptrace';

  constructor(readonly accesses: ReadonlySet<string> | null, readonly peer: Glob | null, modifiers: Modifiers = {}) { super(modifiers); }

  protected body(): string {
    return ['ptrace', ...(this.accesses === null ? [] : [grouped(this.accesses)]), ...(this.peer === null ? [] : [`peer=${quotedIfNeeded(this.peer.text)}`])].join(' ');
  }

  protected coversDetails(other: this): boolean { return covers(this.accesses, other.accesses) && globCovers(this.peer, other.peer); }
  protected sameDetails(other: this): boolean { return sameSet(this.accesses, other.accesses) && sameGlob(this.peer, other.peer); }
  protected details(): readonly Heading[] { return [['Access mode', this.accesses === null ? 'ALL' : listed(this.accesses)], ['Peer', this.peer?.text ?? 'ALL']]; }
}

export class ChangeProfileToolRule extends ToolRule {
  readonly type = 'change_profile';

  constructor(readonly mode: string | null, readonly condition: string | null, readonly target: string | null, modifiers: Modifiers = {}) { super(modifiers); }

  protected body(): string {
    return ['change_profile', ...(this.mode === null ? [] : [this.mode]), ...(this.condition === null ? [] : [quotedIfNeeded(this.condition)]), ...(this.target === null ? [] : [`-> ${quotedIfNeeded(this.target)}`])].join(' ');
  }

  private sameMode(other: this): boolean { return this.mode === 'unsafe' || other.mode === 'unsafe' ? this.mode === other.mode : true; }

  protected coversDetails(other: this): boolean {
    return this.sameMode(other) && (this.condition === null || this.condition === other.condition) && (this.target === null || this.target === other.target);
  }

  protected sameDetails(other: this): boolean { return this.sameMode(other) && this.condition === other.condition && this.target === other.target; }

  protected details(): readonly Heading[] {
    return [...(this.mode === null ? [] : [['Exec Mode', this.mode] as const]), ['Exec Condition', this.condition ?? 'ALL'], ['Target Profile', this.target ?? 'ALL']];
  }
}

export class IncludeToolRule extends ToolRule {
  constructor(readonly type: 'inc_ie' | 'abi', readonly path: string, readonly ifExists: boolean, readonly magic: boolean, comment = '') { super({ comment }); }

  protected body(): string { return `${this.type === 'abi' ? 'abi' : `include${this.ifExists ? ' if exists' : ''}`} ${this.magic ? `<${this.path}>` : `"${this.path}"`}`; }
  override clean(depth = 0): string { return `${indentation(depth)}${this.body()}${this.type === 'abi' ? ',' : ''}${this.comment}`; }
  protected coversDetails(other: this): boolean { return this.path === other.path && (!this.ifExists || other.ifExists) && this.magic === other.magic; }
  protected sameDetails(other: this): boolean { return this.path === other.path && this.ifExists === other.ifExists && this.magic === other.magic; }
  protected details(): readonly Heading[] { return [[this.type === 'abi' ? 'Abi' : 'Include', this.clean()]]; }
}

export class VerbatimToolRule extends ToolRule {
  constructor(readonly type: 'dbus' | 'rlimit' | 'file' | RawRuleType, readonly text: string, modifiers: Modifiers = {}) { super(modifiers); }

  protected body(): string { return this.text; }
  override clean(depth = 0): string { return this.type === 'variable' ? `${indentation(depth)}${this.text}` : super.clean(depth); }
  protected coversDetails(other: this): boolean { return this.text === this.type || this.text === other.text; }
  protected sameDetails(other: this): boolean { return this.text === other.text; }
  protected details(): readonly Heading[] { return [[this.type === 'dbus' ? 'Rule' : this.type, this.clean()]]; }
}

const NOWHERE = { open: () => [], describe: (name: string) => name };

function parsedAlone(statement: string): PolicyProfile {
  const request = { text: `profile tool {\n${statement}\n}\n`, path: null, forceComplain: false, source: NOWHERE };
  return new PolicyParser(request).parse().profiles[0];
}

const PREFIX = /^\s*(audit\s+)?((?:allow|deny)\s+)?/;
const TRAILING_COMMENT = /^((?:[^"]|"[^"]*")*?,)\s*(#.*)$/;

const conditionOf = (conditions: readonly Condition[], name: string): readonly string[] | null => {
  const found = conditions.filter((condition) => condition.name === name).flatMap(({ values }) => values);
  return found.length === 0 ? null : found;
};
const setOf = (values: readonly string[] | null): ReadonlySet<string> | null => (values === null || values.length === 0 ? null : new Set(values));
const peerOf = (conditions: readonly Condition[]): Glob | null => {
  const peer = conditionOf(conditions, 'peer');
  return peer === null ? null : Glob.written(peer[0]);
};

function fileRuleOf(body: string, profile: PolicyProfile, modifiers: Modifiers): ToolRule {
  const [rule] = profile.files;
  const words = body.replace(/^owner\s+/, '');
  if (/^file$/.test(words)) return new FileToolRule({ ...modifiers, path: null, permissions: null, owner: rule.owner === 'owner' });
  if (/^link\s/.test(words)) return new VerbatimToolRule('file', words.replace(/\s+/g, ' '), modifiers);
  const fileKeyword = /^file\s/.test(words);
  const target = rule.exec?.target ?? rule.linkTarget;
  return new FileToolRule({
    ...modifiers, path: Glob.written(rule.path), permissions: new Set([...rule.permissions].filter((permission) => permission !== 'x')),
    exec: !rule.permissions.has('x') ? null : rule.exec === null ? 'x' : execModeOf(rule.exec), target: target === null ? null : Glob.written(target),
    owner: rule.owner === 'owner', fileKeyword, leadingPermissions: !/^["/@]/.test(words.replace(/^file\s+/, '').replace(/^owner\s+/, '')),
  });
}

const KEYWORD_RULES: readonly (readonly [RegExp, VerbatimToolRule['type']])[] = [
  [/^dbus\b/, 'dbus'], [/^(?:mount|remount|umount|unmount)\b/, 'mount'], [/^pivot_root\b/, 'pivot_root'], [/^unix\b/, 'unix'], [/^set\s+rlimit\b/, 'rlimit'],
];
const remembered = new Map<string, () => ToolRule>();

function rememberedRule(statement: string, build: () => () => ToolRule): ToolRule {
  const known = remembered.get(statement);
  if (known !== undefined) return known();
  const made = build();
  remembered.set(statement, made);
  return made();
}

const INCLUDE = /^\s*#?include(\s+if\s+exists)?\s*(?:<(.*)>|"(.*)")\s*(#.*)?$/;
const ABI = /^\s*#?abi\s*(?:<(.*)>|"(.*)"|([^<>"\s]*))\s*,\s*(#.*)?$/;

export function includeRuleOf(line: string): IncludeToolRule | null {
  const found = INCLUDE.exec(line);
  if (found === null) return null;
  return new IncludeToolRule('inc_ie', (found[2] ?? found[3]).trim(), found[1] !== undefined, found[2] !== undefined, found[4] === undefined ? '' : ` ${found[4]}`);
}

export function abiRuleOf(line: string): IncludeToolRule | null {
  const found = ABI.exec(line);
  if (found === null) return null;
  return new IncludeToolRule('abi', (found[1] ?? found[2] ?? found[3]).trim(), false, found[1] !== undefined, found[4] === undefined ? '' : ` ${found[4]}`);
}

export function ruleOf(statement: string): ToolRule {
  const rule = rememberedRule(statement, () => {
    const comment = TRAILING_COMMENT.exec(statement);
    const [prefix, audit, allowed] = PREFIX.exec(statement) as RegExpExecArray;
    const modifiers: Modifiers = {
      audit: audit !== undefined, deny: allowed?.trim() === 'deny', allowKeyword: allowed?.trim() === 'allow', comment: comment === null ? '' : ` ${comment[2].trim()}`,
    };
    const body = (comment?.[1] ?? statement).slice(prefix.length).trim().replace(/\s*,$/, '');
    const profile = parsedAlone(statement);
    const verbatim = KEYWORD_RULES.find(([keyword]) => keyword.test(body));
    if (verbatim !== undefined) return () => new VerbatimToolRule(verbatim[1], body.replace(/\s+/g, ' '), modifiers);
    const [capability] = profile.capabilities;
    if (capability !== undefined) return () => new CapabilityToolRule(setOf(capability.names), modifiers);
    const [network] = profile.network;
    if (network !== undefined) return () => new NetworkToolRule(network.family, network.type, modifiers);
    const [mediation] = profile.mediations;
    if (mediation?.kind === 'signal') {
      return () => new SignalToolRule(setOf(mediation.accesses), setOf(conditionOf(mediation.conditions, 'set')), peerOf(mediation.conditions), modifiers);
    }
    if (mediation?.kind === 'ptrace') return () => new PtraceToolRule(setOf(mediation.accesses), peerOf(mediation.conditions), modifiers);
    if (mediation?.kind === 'change_profile') {
      const mode = /^change_profile\s+(safe|unsafe)\b/.exec(body)?.[1] ?? null;
      return () => new ChangeProfileToolRule(mode, mediation.subject, body.includes('->') ? mediation.target : null, modifiers);
    }
    return () => fileRuleOf(body, profile, modifiers);
  });
  rule.raw = statement.trim();
  return rule;
}

export class RuleSet {
  rules: ToolRule[] = [];

  covers(rule: ToolRule, checkAllowDeny = true): boolean { return this.rules.some((own) => own.covers(rule, checkAllowDeny)); }

  add(rule: ToolRule): void { this.rules.push(rule); }

  addReplacing(rule: ToolRule): number {
    const kept = this.rules.filter((own) => !rule.covers(own));
    const deleted = this.rules.length - kept.length;
    this.rules = [...kept, rule];
    return deleted;
  }

  remove(rule: ToolRule): void { this.rules = this.rules.filter((own) => own !== rule); }

  removeDuplicates(included: RuleSet | null): number {
    const before = this.rules.length;
    if (included !== null) this.rules = this.rules.filter((rule) => !included.covers(rule));
    this.removeOwnDuplicates();
    this.rules.reverse();
    this.removeOwnDuplicates();
    this.rules.reverse();
    return before - this.rules.length;
  }

  private removeOwnDuplicates(): void {
    const all = this.rules;
    this.rules = [];
    for (const rule of all) if (!this.covers(rule)) this.rules.push(rule);
  }

  clean(depth: number): string[] {
    const lines = (denied: boolean): string[] => {
      const found = this.rules.filter((rule) => rule.deny === denied).map((rule) => rule.clean(depth)).sort(byCode);
      return found.length === 0 ? [] : [...found, ''];
    };
    return [...lines(true), ...lines(false)];
  }

  cleanInOrder(depth: number): string[] { return this.rules.length === 0 ? [] : [...this.rules.map((rule) => rule.clean(depth)), '']; }

  fileRules(): FileToolRule[] { return this.rules.filter((rule): rule is FileToolRule => rule instanceof FileToolRule); }
}

export function permissionsFor(rules: RuleSet, path: Glob): GrantedPermissions & { readonly paths: readonly string[] } {
  const all = new Set<FilePermission>();
  const owner = new Set<FilePermission>();
  const paths: string[] = [];
  for (const rule of rules.fileRules()) {
    if (rule.deny || rule.permissions === null || rule.permissions.size === 0 || rule.path === null || !rule.path.matches(path)) continue;
    for (const permission of rule.permissions) (rule.owner ? owner : all).add(permission);
    paths.push(rule.path.text);
  }
  return { all, owner, paths };
}
