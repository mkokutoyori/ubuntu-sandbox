import type { INode, VirtualFileSystem } from '../VirtualFileSystem';
import { canonicalBinPath } from '../service/CriticalFiles';
import { fnmatch, hasMagic } from '../fs/Glob';
import { base64ToBytes, bytesToHex, fileTextToBytes } from '@/crypto/encoding';
import { sha224, sha256 } from '@/crypto/hash/sha256';
import { sha384, sha512 } from '@/crypto/hash/sha512';
import { DEFAULT_TIMESTAMP_TIMEOUT_MINUTES } from './SudoTickets';
import { defaultsAreValid } from './SudoersChecks';
import {
  aliasKey, formatDefaultsSetting, parseSudoers, quoted,
  type AliasKind, type CommandSpec, type CommandTags, type DefaultsScopeKind, type DefaultsSetting, type IncludedFile, type SudoersDiagnostic,
  type SudoersMember, type SudoersPrivilege, type SudoersTree, type UserSpec,
} from './SudoersGrammar';

export const SUDOERS_PATH = '/etc/sudoers';

export interface SudoActor {
  readonly user: string;
  readonly uid: number;
  readonly groups: readonly string[];
  readonly gids: readonly number[];
}

export interface SudoHost {
  readonly name: string;
  readonly addresses: readonly string[];
}

export interface SudoTarget {
  readonly actor: SudoActor;
}

export interface SudoCommandLine {
  readonly path: string;
  readonly args: readonly string[];
}

export type SudoVerdict =
  | { readonly kind: 'allowed'; readonly spec: CommandSpec }
  | { readonly kind: 'denied' }
  | { readonly kind: 'unknown-user' }
  | { readonly kind: 'unknown-host' };

export interface SudoPolicyLoadResult {
  readonly engine: SudoPolicyEngine | null;
  readonly failed: boolean;
  readonly diagnostics: readonly SudoersDiagnostic[];
  readonly checkedFiles: readonly string[];
  readonly tree: SudoersTree;
}

const DIGESTS: Readonly<Record<string, (input: Uint8Array) => Uint8Array>> = { sha224, sha256, sha384, sha512 };
const SCOPE_ALIASES: Readonly<Record<DefaultsScopeKind, AliasKind>> = { user: 'User_Alias', host: 'Host_Alias', runas: 'Runas_Alias', command: 'Cmnd_Alias' };
const COMMAND_QUOTED = ':\\,=#" \t';

function toInteger(address: string): number | null {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null;
  return parts.reduce((total, part) => total * 256 + part, 0);
}

function networkHolds(network: string, address: string): boolean {
  const [base, suffix] = network.split('/');
  if (suffix === undefined) return base === address;
  const mask = suffix.includes('.') ? toInteger(suffix) : /^\d+$/.test(suffix) && Number(suffix) >= 1 && Number(suffix) <= 32 ? 2 ** 32 - 2 ** (32 - Number(suffix)) : null;
  const start = toInteger(base);
  const candidate = toInteger(address);
  if (mask === null || start === null || candidate === null) return false;
  return ((start & mask) >>> 0) === ((candidate & mask) >>> 0);
}

function pathMatches(pattern: string, path: string): boolean {
  const expected = pattern.split('/');
  const actual = path.split('/');
  return expected.length === actual.length && expected.every((part, index) => fnmatch(part, actual[index]));
}

function argumentsMatch(member: SudoersMember, args: readonly string[]): boolean {
  if (member.args === null || (args.length === 0 && member.args === '""')) return true;
  return member.name === 'sudoedit' ? pathMatches(member.args, args.join(' ')) : fnmatch(member.args, args.join(' '));
}

function lastVerdict(members: readonly SudoersMember[], judge: (member: SudoersMember) => boolean | null): boolean | null {
  for (let i = members.length - 1; i >= 0; i--) {
    const verdict = judge(members[i]);
    if (verdict !== null) return verdict;
  }
  return null;
}

function sameList(a: readonly SudoersMember[] | null, b: readonly SudoersMember[] | null): boolean {
  return a === b;
}

export class SudoDefaults {
  constructor(readonly settings: readonly DefaultsSetting[]) {}

  private last(name: string): DefaultsSetting | undefined {
    return this.settings.filter((setting) => setting.name === name).at(-1);
  }

  flag(name: string, fallback: boolean): boolean {
    const setting = this.last(name);
    return setting === undefined ? fallback : !setting.negated;
  }

  text(name: string): string | undefined {
    return this.last(name)?.value ?? undefined;
  }

  number(name: string, fallback: number): number {
    const setting = this.last(name);
    return setting === undefined ? fallback : setting.value === null ? 0 : Number(setting.value);
  }

  tuple(name: string, fallback: string): string {
    const setting = this.last(name);
    return setting === undefined ? fallback : setting.negated ? 'never' : setting.value ?? fallback;
  }

  get logfile(): string | undefined { return this.text('logfile'); }
  get securePath(): string | undefined { return this.text('secure_path'); }
  get timestampTimeoutMinutes(): number { return this.number('timestamp_timeout', DEFAULT_TIMESTAMP_TIMEOUT_MINUTES); }
}

export class SudoPolicyEngine {
  constructor(
    private readonly tree: SudoersTree,
    private readonly host: SudoHost,
    private readonly readCommand: (path: string) => string | null,
    private readonly now: () => number,
  ) {}

  private judge(member: SudoersMember, kind: AliasKind, matches: (member: SudoersMember) => boolean, open: readonly string[] = []): boolean | null {
    const signed = (verdict: boolean): boolean => (member.negated ? !verdict : verdict);
    if (member.kind === 'all') return signed(true);
    if (member.kind === 'alias') {
      const alias = this.tree.aliases.get(aliasKey(kind, member.name));
      if (alias !== undefined) {
        if (open.includes(member.name)) return null;
        const verdict = lastVerdict(alias.members, (inner) => this.judge(inner, kind, matches, [...open, member.name]));
        return verdict === null ? null : signed(verdict);
      }
    }
    return matches(member) ? signed(true) : null;
  }

  private userMatches(members: readonly SudoersMember[], actor: SudoActor, kind: AliasKind = 'User_Alias'): boolean | null {
    return lastVerdict(members, (member) => this.judge(member, kind, (leaf) => {
      if (leaf.kind === 'group') {
        const name = leaf.name.slice(1);
        return name.startsWith('#') ? actor.gids.includes(Number(name.slice(1))) : actor.groups.includes(name);
      }
      if (leaf.kind !== 'word' && leaf.kind !== 'alias') return false;
      return leaf.name.startsWith('#') ? Number(leaf.name.slice(1)) === actor.uid : leaf.name === actor.user;
    }));
  }

  private hostMatches(members: readonly SudoersMember[]): boolean | null {
    return lastVerdict(members, (member) => this.judge(member, 'Host_Alias', (leaf) => {
      if (leaf.kind === 'network') return this.host.addresses.some((address) => networkHolds(leaf.name, address));
      if (leaf.kind !== 'word' && leaf.kind !== 'alias') return false;
      const name = leaf.name.includes('.') ? this.host.name : this.host.name.split('.')[0];
      return fnmatch(leaf.name, name, { nocase: true });
    }));
  }

  runsAsOneself(actor: SudoActor, target: SudoTarget, command: SudoCommandLine): boolean {
    const verdict = this.evaluate(actor, target, command, true);
    return verdict.kind === 'allowed' && verdict.spec.runasUsers?.some((member) => member.kind === 'self') === true;
  }

  private runasMatches(spec: CommandSpec, actor: SudoActor, target: SudoTarget, anyoneIsOneself: boolean): boolean | null {
    if (spec.runasUsers === null && spec.runasGroups === null) return target.actor.user === this.runasDefault() ? true : null;
    if (spec.runasUsers === null) return null;
    return lastVerdict(spec.runasUsers, (member) => (member.kind === 'self'
      ? (anyoneIsOneself || target.actor.user === actor.user ? !member.negated : null)
      : this.judge(member, 'Runas_Alias', (leaf) => this.userMatches([{ ...leaf, negated: false }], target.actor, 'Runas_Alias') === true)));
  }

  private commandMatches(member: SudoersMember, command: SudoCommandLine): boolean | null {
    return this.judge(member, 'Cmnd_Alias', (leaf) => leaf.kind === 'command' && this.pathAllowed(leaf, command) && this.digestMatches(leaf, command.path));
  }

  private pathAllowed(member: SudoersMember, command: SudoCommandLine): boolean {
    if (member.name === 'sudoedit' || command.path === 'sudoedit') return member.name === command.path && argumentsMatch(member, command.args);
    const path = canonicalBinPath(command.path);
    if (member.name.endsWith('/')) return canonicalBinPath(member.name.slice(0, -1) + path.slice(path.lastIndexOf('/'))) === path;
    const named = hasMagic(member.name)
      ? pathMatches(member.name, path) || pathMatches(member.name, command.path)
      : canonicalBinPath(member.name.replace(/\\(.)/g, '$1')) === path;
    return named && argumentsMatch(member, command.args);
  }

  private digestMatches(member: SudoersMember, path: string): boolean {
    if (member.digests.length === 0) return true;
    const content = this.readCommand(path);
    if (content === null) return false;
    return member.digests.some(({ algorithm, value }) => {
      const digest = DIGESTS[algorithm](fileTextToBytes(content));
      return value.length === digest.length * 2 ? bytesToHex(digest) === value.toLowerCase() : bytesToHex(base64ToBytes(value)) === bytesToHex(digest);
    });
  }

  private scopeApplies(setting: DefaultsSetting, actor: SudoActor, target: SudoTarget | null, command: SudoCommandLine | null): boolean {
    const { scope } = setting;
    if (scope === null) return true;
    if (scope.kind === 'user') return this.userMatches(scope.members, actor) === true;
    if (scope.kind === 'host') return this.hostMatches(scope.members) === true;
    if (scope.kind === 'runas') return target !== null && this.userMatches(scope.members, target.actor, 'Runas_Alias') === true;
    return command !== null && lastVerdict(scope.members, (member) => this.commandMatches(member, command)) === true;
  }

  defaultsFor(actor: SudoActor, target: SudoTarget | null = null, command: SudoCommandLine | null = null): SudoDefaults {
    const applicable = this.tree.defaults.filter((setting) => defaultsAreValid(setting) && this.scopeApplies(setting, actor, target, command));
    const late = (setting: DefaultsSetting): boolean => setting.scope?.kind === 'runas' || setting.scope?.kind === 'command';
    return new SudoDefaults([...applicable.filter((setting) => !late(setting)), ...applicable.filter(late)]);
  }

  runasDefault(): string {
    return this.tree.defaults.filter((setting) => setting.scope === null && setting.name === 'runas_default').at(-1)?.value ?? 'root';
  }

  private specsOf(actor: SudoActor): UserSpec[] {
    return this.tree.userSpecs.filter((spec) => this.userMatches(spec.users, actor) === true);
  }

  private privilegesOf(actor: SudoActor): SudoersPrivilege[] {
    return this.specsOf(actor).flatMap((spec) => spec.privileges).filter((privilege) => this.hostMatches(privilege.hosts) === true);
  }

  hasAnyAccess(actor: SudoActor): boolean {
    return this.privilegesOf(actor).length > 0;
  }

  evaluate(actor: SudoActor, target: SudoTarget, command: SudoCommandLine, anyoneIsOneself = false): SudoVerdict {
    if (this.specsOf(actor).length === 0) return { kind: 'unknown-user' };
    const privileges = this.privilegesOf(actor);
    if (privileges.length === 0) return { kind: 'unknown-host' };
    const instant = this.now();
    for (const privilege of [...privileges].reverse()) {
      for (const spec of [...privilege.commands].reverse()) {
        if (instant < (spec.options.notBefore ?? -Infinity) || instant > (spec.options.notAfter ?? Infinity)) continue;
        if (this.runasMatches(spec, actor, target, anyoneIsOneself) !== true) continue;
        const verdict = this.commandMatches(spec.command, command);
        if (verdict !== null) return verdict && spec.options.chroot === undefined ? { kind: 'allowed', spec } : { kind: 'denied' };
      }
    }
    return { kind: 'denied' };
  }

  waivesPassword(actor: SudoActor, setting: 'listpw' | 'verifypw'): boolean {
    const defaults = this.defaultsFor(actor);
    if (!defaults.flag('authenticate', true)) return true;
    const demand = defaults.tuple(setting, setting === 'listpw' ? 'any' : 'all');
    const waived = this.privilegesOf(actor).flatMap((privilege) => privilege.commands).map((spec) => spec.tags.nopasswd === true);
    if (demand === 'never') return true;
    if (demand === 'any') return waived.some(Boolean);
    return demand === 'all' && waived.every(Boolean);
  }

  mayList(actor: SudoActor, command: SudoCommandLine): boolean {
    return this.privilegesOf(actor).some((privilege) => privilege.commands.some((spec) => this.commandMatches(spec.command, command) === true));
  }

  private describe(member: SudoersMember, kind: AliasKind, separator: string, negated = member.negated, open: readonly string[] = []): string {
    const sign = negated ? '!' : '';
    const alias = member.kind === 'alias' && !open.includes(member.name) ? this.tree.aliases.get(aliasKey(kind, member.name)) : undefined;
    if (alias !== undefined) {
      return alias.members.map((inner) => this.describe(inner, kind, separator, negated ? !inner.negated : inner.negated, [...open, member.name])).join(separator);
    }
    if (member.kind === 'all') return `${sign}ALL`;
    if (member.kind === 'self') return sign;
    if (member.kind === 'command') {
      const digests = member.digests.length === 0 ? '' : `${member.digests.map((digest) => `${digest.algorithm}:${digest.value}`).join(', ')} `;
      return `${digests}${sign}${quoted(member.name, COMMAND_QUOTED)}${member.args === null ? '' : ` ${quoted(member.args)}`}`;
    }
    if (/^#\d+$/.test(member.name)) return `${sign}${member.name}`;
    return /[ \t]/.test(member.name) ? `${sign}"${quoted(member.name, '"')}"` : `${sign}${quoted(member.name)}`;
  }

  private runasUsers(spec: CommandSpec, actor: SudoActor): string {
    if (spec.runasUsers === null) return spec.runasGroups === null ? this.runasDefault() : actor.user;
    return spec.runasUsers.map((member) => (member.kind === 'self' ? actor.user : this.describe(member, 'Runas_Alias', ', '))).join(', ');
  }

  private runasGroups(spec: CommandSpec): string | null {
    return spec.runasGroups === null ? null : spec.runasGroups.map((member) => this.describe(member, 'Runas_Alias', ', ')).join(', ');
  }

  listedDefaults(actor: SudoActor): string[] {
    return this.tree.defaults.filter((setting) => (setting.scope === null || setting.scope.kind === 'user' || setting.scope.kind === 'host')
      && this.scopeApplies(setting, actor, null, null)).map(formatDefaultsSetting);
  }

  listedBoundDefaults(): string[] {
    let text = '';
    for (const [kind, mark] of [['runas', '>'], ['command', '!']] as const) {
      let scope: DefaultsSetting['scope'] = null;
      for (const setting of this.tree.defaults) {
        if (setting.scope?.kind !== kind) continue;
        if (setting.scope === scope) { text += `, ${formatDefaultsSetting(setting)}`; continue; }
        if (scope !== null) text += '\n';
        scope = setting.scope;
        text += `    Defaults${mark}${scope.members.map((member) => this.describe(member, SCOPE_ALIASES[kind], ', ')).join(', ')} ${formatDefaultsSetting(setting)}`;
      }
    }
    return text === '' ? [] : text.split('\n');
  }

  listedPrivileges(actor: SudoActor): string[] {
    return this.privilegesOf(actor).flatMap((privilege) => {
      const lines: string[] = [];
      privilege.commands.forEach((spec, index) => {
        const previous = privilege.commands[index - 1];
        const starts = previous === undefined || !sameList(spec.runasUsers, previous.runasUsers) || !sameList(spec.runasGroups, previous.runasGroups);
        const text = `${describeOptions(spec, previous)}${this.describe(spec.command, 'Cmnd_Alias', ', ')}`;
        const groups = this.runasGroups(spec);
        if (starts) lines.push(`    (${this.runasUsers(spec, actor)}${groups === null ? '' : ` : ${groups}`}) ${text}`);
        else lines[lines.length - 1] += `, ${text}`;
      });
      return lines;
    });
  }

  listedEntries(actor: SudoActor): string[] {
    return this.privilegesOf(actor).flatMap((privilege) => privilege.commands.flatMap((spec, index) => {
      const command = `\t${this.describe(spec.command, 'Cmnd_Alias', '\n\t')}`;
      const previous = privilege.commands[index - 1];
      if (previous !== undefined && sameList(spec.runasUsers, previous.runasUsers) && sameList(spec.runasGroups, previous.runasGroups)
        && JSON.stringify([spec.tags, spec.options]) === JSON.stringify([previous.tags, previous.options])) return [command];
      const { tags, options } = spec;
      const named = ([name, value]: readonly [string, boolean | undefined]): string[] => (value === undefined ? [] : [value ? name : `!${name}`]);
      const listed = ([
        ['setenv', tags.setenv], ['noexec', tags.noexec], ['intercept', tags.intercept], ['authenticate', tags.nopasswd === undefined ? undefined : !tags.nopasswd],
        ['log_input', tags.logInput], ['log_output', tags.logOutput],
      ] as const).flatMap(named);
      const groups = this.runasGroups(spec);
      return [
        '', 'Sudoers entry:', `    RunAsUsers: ${this.runasUsers(spec, actor)}`, ...(groups === null ? [] : [`    RunAsGroups: ${groups}`]),
        ...(listed.length === 0 ? [] : [`    Options: ${listed.join(', ')}`]),
        ...(options.chroot === undefined ? [] : [`    Chroot: ${options.chroot}`]), ...(options.cwd === undefined ? [] : [`    Cwd: ${options.cwd}`]),
        ...(options.timeout === undefined || options.timeout === 0 ? [] : [`    Timeout: ${options.timeout}`]),
        ...(options.notBefore === undefined ? [] : [`    NotBefore: ${generalizedTime(options.notBefore)}`]),
        ...(options.notAfter === undefined ? [] : [`    NotAfter: ${generalizedTime(options.notAfter)}`]),
        '    Commands:', command,
      ];
    }));
  }
}

function generalizedTime(instant: number): string {
  return `${new Date(instant).toISOString().slice(0, 19).replace(/[-:T]/g, '')}Z`;
}

const TAG_WORDS: ReadonlyArray<readonly [keyof CommandTags, string, string]> = [
  ['setenv', 'SETENV', 'NOSETENV'], ['intercept', 'INTERCEPT', 'NOINTERCEPT'], ['noexec', 'NOEXEC', 'EXEC'], ['nopasswd', 'NOPASSWD', 'PASSWD'],
  ['logInput', 'LOG_INPUT', 'NOLOG_INPUT'], ['logOutput', 'LOG_OUTPUT', 'NOLOG_OUTPUT'], ['mail', 'MAIL', 'NOMAIL'], ['follow', 'FOLLOW', 'NOFOLLOW'],
];

function describeOptions(spec: CommandSpec, previous: CommandSpec | undefined): string {
  const { options } = spec;
  const changed = <K extends keyof CommandSpec['options']>(name: K): boolean => options[name] !== undefined && options[name] !== previous?.options[name];
  return [
    ...(changed('chroot') ? [`CHROOT=${options.chroot} `] : []), ...(changed('cwd') ? [`CWD=${options.cwd} `] : []),
    ...(changed('timeout') && options.timeout !== 0 ? [`TIMEOUT=${options.timeout} `] : []),
    ...(changed('notBefore') ? [`NOTBEFORE=${generalizedTime(options.notBefore!)} `] : []),
    ...(changed('notAfter') ? [`NOTAFTER=${generalizedTime(options.notAfter!)} `] : []),
    ...TAG_WORDS.flatMap(([tag, set, unset]) => (spec.tags[tag] === undefined || spec.tags[tag] === previous?.tags[tag] ? [] : [`${spec.tags[tag] ? set : unset}: `])),
  ].join('');
}

export function insecureSudoersFile(inode: INode): string | null {
  if (inode.type !== 'file') return 'is not a regular file';
  if (inode.uid !== 0) return `is owned by uid ${inode.uid}, should be 0`;
  if ((inode.permissions & 0o002) !== 0) return 'is world writable';
  if ((inode.permissions & 0o020) !== 0 && inode.gid !== 0) return `is owned by gid ${inode.gid}, should be 0`;
  return null;
}

interface PolicyEvidence {
  readonly host: string;
  readonly nodes: ReadonlyArray<{ readonly path: string; readonly inode: INode | null; readonly state: string; readonly content: string | null }>;
}

const loadedPolicies = new WeakMap<VirtualFileSystem, { readonly evidence: PolicyEvidence; readonly result: SudoPolicyLoadResult }>();

function evidenceOf(vfs: VirtualFileSystem, host: SudoHost, paths: readonly string[]): PolicyEvidence {
  return {
    host: [host.name, ...host.addresses].join(' '),
    nodes: paths.map((path) => {
      const inode = vfs.resolveInode(path);
      if (inode === null) return { path, inode, state: '', content: null };
      const names = inode.type === 'directory' ? (vfs.listDirectory(path) ?? []).map((entry) => entry.name).join('/') : '';
      return { path, inode, state: `${inode.uid}:${inode.gid}:${inode.permissions}:${names}`, content: inode.type === 'file' ? inode.content : null };
    }),
  };
}

function sameEvidence(a: PolicyEvidence, b: PolicyEvidence): boolean {
  return a.host === b.host && a.nodes.every((node, index) => {
    const other = b.nodes[index];
    return node.inode === other.inode && node.state === other.state && node.content === other.content;
  });
}

export type SudoersReader = 'sudo' | 'visudo';

function skipsDirectoryEntry(name: string): boolean {
  return name === '.' || name === '..' || name.includes('.') || name.endsWith('~');
}

export function readSudoers(vfs: VirtualFileSystem, start: string, reader: SudoersReader, hostname: string) {
  const missing = (path: string): string => (reader === 'sudo' ? `unable to stat ${path}: No such file or directory` : `${path}: No such file or directory`);
  const consulted = new Set<string>([start]);
  const openFile = (path: string, report: (text: string) => void): IncludedFile | null => {
    consulted.add(path);
    const inode = vfs.resolveInode(path);
    const refused = inode === null ? missing(path) : reader === 'sudo' ? insecureSudoersFile(inode) : null;
    if (refused !== null) { report(inode === null ? refused : `${path} ${refused}`); return null; }
    return { path, content: vfs.readFile(path) ?? '' };
  };
  const parsed = parseSudoers(start, vfs.readFile(start) ?? '', (written, directory, from, report) => {
    const expanded = written.replaceAll('%h', hostname);
    const target = expanded.startsWith('/') ? expanded : `${from.slice(0, from.lastIndexOf('/') + 1)}${expanded}`;
    if (!directory) {
      const file = openFile(target, report);
      return file === null ? null : [file];
    }
    consulted.add(target);
    const inode = vfs.resolveInode(target);
    if (inode === null) return [];
    if (inode.type !== 'directory') { report(`${target}: Not a directory`); return []; }
    if (inode.uid !== 0) { report(`${target} is owned by uid ${inode.uid}, should be 0`); return []; }
    if ((inode.permissions & 0o002) !== 0) { report(`${target} is world writable`); return []; }
    const names = (vfs.listDirectory(target) ?? []).map((entry) => entry.name).filter((name) => !skipsDirectoryEntry(name)).sort();
    return names.flatMap((name) => {
      const path = `${target.replace(/\/+$/, '')}/${name}`;
      return vfs.resolveInode(path)?.type === 'file' ? openFile(path, report) ?? [] : [];
    });
  });
  return { ...parsed, consulted: [...consulted] };
}

export function loadSudoPolicy(vfs: VirtualFileSystem, host: SudoHost, now: () => number): SudoPolicyLoadResult {
  const known = loadedPolicies.get(vfs);
  if (known !== undefined && sameEvidence(known.evidence, evidenceOf(vfs, host, known.evidence.nodes.map((node) => node.path)))) return known.result;
  const inode = vfs.resolveInode(SUDOERS_PATH);
  const refused = inode === null ? `unable to stat ${SUDOERS_PATH}: No such file or directory` : insecureSudoersFile(inode);
  if (refused !== null) {
    const text = inode === null ? refused : `${SUDOERS_PATH} ${refused}`;
    return {
      engine: null, failed: true, checkedFiles: [], tree: { aliases: new Map(), userSpecs: [], defaults: [] },
      diagnostics: [{ kind: 'warning', file: SUDOERS_PATH, line: 0, text }],
    };
  }
  const parsed = readSudoers(vfs, SUDOERS_PATH, 'sudo', host.name);
  const result: SudoPolicyLoadResult = {
    engine: parsed.unreadable ? null : new SudoPolicyEngine(parsed, host, (path) => vfs.readFile(path), now),
    failed: parsed.failed, diagnostics: parsed.diagnostics, checkedFiles: parsed.files, tree: parsed,
  };
  loadedPolicies.set(vfs, { evidence: evidenceOf(vfs, host, parsed.consulted), result });
  return result;
}
