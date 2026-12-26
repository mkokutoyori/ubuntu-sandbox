import { strtolWhole } from '@/network/core/CRuntime';
import { parseGnuDate } from '@/network/core/time/GnuDateInput';
import { TimeZone } from '@/network/core/time/TimeZone';
import { hashPassword, type CryptMethod } from '@/crypto/passwords';
import { getoptDiagnostic, shortOptions, type LongOption } from '../commands/Getopt';
import type { LinuxIamDomainEvent } from '../iam/events';
import { loginDefsValue } from '../iam/fs/LoginDefs';
import { IAM_PATHS } from '../iam/fs/IamPaths';
import type { VirtualFileSystem } from '../VirtualFileSystem';
import {
  GROUP_FORMAT, GSHADOW_FORMAT, PASSWD_FORMAT, RecordFile, SHADOW_FORMAT, SUBORDINATE_FORMAT,
  type GroupRecord, type GshadowRecord, type PasswdRecord, type RecordFormat, type ShadowRecord, type SubordinateRange,
} from './AccountRecords';

export const DAY_MS = 86_400_000;
export const E_SUCCESS = 0;
export const E_USAGE = 2;
export const E_BAD_ARG = 3;

const EXTRAUSERS_DIRECTORY = '/var/lib/extrausers';
const LOGIN_DEFS_ITEMS: ReadonlySet<string> = new Set([
  'CHFN_RESTRICT', 'CONSOLE_GROUPS', 'CONSOLE', 'CREATE_HOME', 'DEFAULT_HOME', 'ENCRYPT_METHOD', 'ENV_PATH', 'ENV_SUPATH', 'ERASECHAR', 'FAIL_DELAY',
  'FAKE_SHELL', 'GID_MAX', 'GID_MIN', 'HOME_MODE', 'HUSHLOGIN_FILE', 'KILLCHAR', 'LASTLOG_UID_MAX', 'LOGIN_RETRIES', 'LOGIN_TIMEOUT', 'LOG_OK_LOGINS',
  'LOG_UNKFAIL_ENAB', 'MAIL_DIR', 'MAIL_FILE', 'MAX_MEMBERS_PER_GROUP', 'MD5_CRYPT_ENAB', 'PASS_MAX_DAYS', 'PASS_MIN_DAYS', 'PASS_WARN_AGE',
  'SHA_CRYPT_MAX_ROUNDS', 'SHA_CRYPT_MIN_ROUNDS', 'SUB_GID_COUNT', 'SUB_GID_MAX', 'SUB_GID_MIN', 'SUB_UID_COUNT', 'SUB_UID_MAX', 'SUB_UID_MIN',
  'SULOG_FILE', 'SU_NAME', 'SYS_GID_MAX', 'SYS_GID_MIN', 'SYS_UID_MAX', 'SYS_UID_MIN', 'TTYGROUP', 'TTYPERM', 'TTYTYPE_FILE', 'UID_MAX', 'UID_MIN',
  'UMASK', 'USERDEL_CMD', 'USERGROUPS_ENAB', 'SYSLOG_SG_ENAB', 'SYSLOG_SU_ENAB',
]);

export interface ShadowToolHost {
  readonly vfs: VirtualFileSystem;
  readonly deviceId: string;
  nowMs(): number;
  workingDirectory(): string;
  caller(): { readonly uid: number; readonly gid: number; readonly name: string; readonly tty: string | null };
  processOf(uid: number): number | null;
  log(program: string, priority: 'info' | 'warning' | 'err', message: string): void;
  lockRefusal(program: string, path: string, setuid: boolean): string | null;
  publish(event: LinuxIamDomainEvent): void;
  createMailbox(path: string, uid: number, gid: number): void;
  moveLastLogin(from: number, to: number): void;
  resetLastLogin(uid: number): void;
  runCommand(path: string, args: readonly string[]): void;
  authenticate(service: string, ask: (prompt: string) => string | null): PamVerdict;
  changePasswordThroughPam(service: string, name: string, password: string): PamVerdict;
}

export interface PamVerdict { readonly messages: readonly string[]; readonly failure: string | null }

export interface Question { readonly prompt: string; readonly hidden: boolean }

export interface ShadowToolResult { readonly output: string; readonly stderr: string; readonly exitCode: number; readonly awaits?: Question }

export interface ToolInput { readonly answers: readonly string[]; readonly terminal: boolean }

export class AwaitedAnswer extends Error {
  constructor(readonly question: Question) { super(question.prompt); }
}

export class ToolExit extends Error {
  constructor(readonly status: number) { super(`exit ${status}`); }
}

type FileKind = 'passwd' | 'shadow' | 'group' | 'gshadow' | 'subuid' | 'subgid';

const DEFAULT_CRYPT_METHOD: CryptMethod = 'des';
const CONFIGURED_METHODS: Readonly<Record<string, CryptMethod>> = { DES: 'des', MD5: 'md5', SHA256: 'sha256', SHA512: 'sha512' };

export interface OptionSeen { readonly letter: string; readonly argument: string }

export class AccountSession {
  private out = '';
  private err = '';
  private root = '';
  private shownRoot: string | null = null;
  private extrausers = false;
  private readonly overrides = new Map<string, string>();
  private readonly files = new Map<FileKind, RecordFile<{ name: string }>>();
  private readonly opened = new Set<FileKind>();
  private readonly events: LinuxIamDomainEvent[] = [];

  private readonly answers: string[];

  constructor(readonly program: string, readonly host: ShadowToolHost, private readonly input: ToolInput) {
    this.answers = [...input.answers];
  }

  get onTerminal(): boolean { return this.input.terminal; }

  write(text: string): void { this.out += text; }
  print(text: string): void { this.out += `${text}\n`; }
  warn(text: string): void { this.err += `${text}\n`; }
  complain(text: string): void { this.warn(`${this.program}: ${text}`); }

  private failed: () => void = () => {};

  onFailure(settle: () => void): void { this.failed = settle; }

  fail(status: number, text?: string): never {
    if (text !== undefined) this.complain(text);
    this.failed();
    throw new ToolExit(status);
  }

  usage(status: number, text: string): never {
    if (status === E_SUCCESS) this.out += text;
    else this.err += text;
    throw new ToolExit(status);
  }

  log(message: string, priority: 'info' | 'warning' | 'err' = 'info'): void {
    this.host.log(this.program, priority, message);
  }

  announce(event: LinuxIamDomainEvent): void { this.events.push(event); }

  result(status: number): ShadowToolResult {
    return { output: this.out, stderr: this.err, exitCode: status };
  }

  options(args: readonly string[], letters: string, long: readonly LongOption[], usage: (status: number) => never, usageStatus = E_USAGE): { seen: OptionSeen[]; operands: string[] } {
    const seen: OptionSeen[] = [];
    const operands: string[] = [];
    for (const option of shortOptions(args, letters, long)) {
      if (option.kind === 'operand') operands.push(option.value);
      else if (option.kind === 'option') seen.push({ letter: option.letter, argument: option.argument ?? '' });
      else {
        this.pending = () => { this.warn(getoptDiagnostic(this.program, option)); usage(usageStatus); };
        break;
      }
    }
    return { seen, operands };
  }

  private pending: (() => void) | null = null;

  settleOptions(): void {
    this.pending?.();
  }

  chroot(directory: string): void {
    if (!directory.startsWith('/')) this.fail(E_BAD_ARG, `invalid chroot path '${directory}'`);
    if (!this.host.vfs.exists(directory)) this.fail(E_BAD_ARG, `cannot access chroot directory ${directory}: No such file or directory`);
    this.root = directory.replace(/\/+$/, '');
  }

  prefix(directory: string): void {
    if (directory === '' || directory === '/') return;
    this.root = this.host.vfs.normalizePath(directory, this.host.workingDirectory()).replace(/\/+$/, '');
    this.shownRoot = directory;
  }

  applyRoots(seen: readonly OptionSeen[], chrootLetter = 'R'): void {
    for (const letter of [chrootLetter, 'P']) {
      const given = seen.filter((option) => option.letter === letter);
      if (given.length > 1) this.fail(E_BAD_ARG, `multiple --${letter === 'P' ? 'prefix' : 'root'} options`);
      if (given.length === 0) continue;
      if (letter === 'P') this.prefix(given[0].argument);
      else this.chroot(given[0].argument);
    }
  }

  get isPrefixed(): boolean { return this.shownRoot !== null; }
  get isRelocated(): boolean { return this.root !== ''; }

  useExtraUsers(): void { this.extrausers = true; }

  real(path: string): string { return `${this.root}${path}`; }
  shown(path: string): string { return this.shownRoot === null ? path : `${this.shownRoot}/${path}`; }

  private readonly given = new Map<FileKind, string>();

  useFile(kind: FileKind, path: string): void { this.given.set(kind, path); }

  shownPath(kind: FileKind): string { return this.given.get(kind) ?? this.shown(this.pathOf(kind)); }

  isGiven(kind: FileKind): boolean { return this.given.has(kind); }

  private pathOf(kind: FileKind): string {
    const given = this.given.get(kind);
    if (given !== undefined) return this.host.vfs.normalizePath(given, this.host.workingDirectory());
    return this.extrausers ? `${EXTRAUSERS_DIRECTORY}/${kind}` : IAM_PATHS[kind];
  }

  private file<T extends { name: string }>(kind: FileKind, format: RecordFormat<T>): RecordFile<T> {
    const known = this.files.get(kind);
    if (known !== undefined) return known as unknown as RecordFile<T>;
    const path = this.pathOf(kind);
    const file = new RecordFile<T>(this.real(path), this.given.get(kind) ?? this.shown(path), format, this.host.vfs.readFile(this.real(path)));
    this.files.set(kind, file as unknown as RecordFile<{ name: string }>);
    return file;
  }

  get passwd(): RecordFile<PasswdRecord> { return this.file('passwd', PASSWD_FORMAT); }
  get shadow(): RecordFile<ShadowRecord> { return this.file('shadow', SHADOW_FORMAT); }
  get group(): RecordFile<GroupRecord> { return this.file('group', GROUP_FORMAT); }
  get gshadow(): RecordFile<GshadowRecord> { return this.file('gshadow', GSHADOW_FORMAT); }
  get subuid(): RecordFile<SubordinateRange> { return this.file('subuid', SUBORDINATE_FORMAT); }
  get subgid(): RecordFile<SubordinateRange> { return this.file('subgid', SUBORDINATE_FORMAT); }

  present(kind: FileKind): boolean {
    return this.host.vfs.exists(this.real(this.pathOf(kind)));
  }

  open(kind: FileKind, lockStatus: number, setuid = false, openStatus = lockStatus): void {
    if (this.opened.has(kind)) return;
    const refused = this.host.lockRefusal(this.program, this.real(this.pathOf(kind)), setuid);
    if (refused !== null) {
      this.warn(refused);
      this.fail(refused.includes('cannot lock') ? lockStatus : openStatus);
    }
    this.opened.add(kind);
  }

  ask(prompt: string, hidden = false): string | null {
    const answer = this.answers.shift();
    if (this.input.terminal) {
      if (answer === undefined) throw new AwaitedAnswer({ prompt, hidden });
      this.out = '';
      this.err = '';
    } else if (hidden) this.err += prompt;
    else this.out += prompt;
    return answer ?? null;
  }

  editField(label: string, current: string, longest = 199): string {
    const answer = this.ask(`\t${label} [${current}]: `);
    return answer === null || answer === '' ? current : answer.trim().slice(0, longest);
  }

  confirms(question: string, readOnly: boolean): boolean {
    if (readOnly) {
      this.print(`${question}No`);
      return false;
    }
    return /^y/i.test(this.ask(question) ?? '');
  }

  authenticate(service: string, status: number): void {
    const { messages, failure } = this.host.authenticate(service, (prompt) => this.ask(prompt, true));
    for (const message of messages) this.warn(message.replace(/\n$/, ''));
    if (failure === null) return;
    this.log(failure, 'err');
    this.fail(status, `PAM: ${failure}`);
  }

  encrypt(password: string, method: CryptMethod | null = null, rounds: number | null = null): string {
    if (method !== null) return hashPassword(password, { method, rounds });
    const configured = CONFIGURED_METHODS[this.setting('ENCRYPT_METHOD') ?? ''] ?? (this.flag('MD5_CRYPT_ENAB') ? 'md5' : DEFAULT_CRYPT_METHOD);
    const least = this.number('SHA_CRYPT_MIN_ROUNDS', -1);
    const most = this.number('SHA_CRYPT_MAX_ROUNDS', -1);
    return hashPassword(password, { method: configured, rounds: least === -1 && most === -1 ? null : Math.max(least, most) });
  }

  end(result: ShadowToolResult): never {
    this.out += result.output;
    this.err += result.stderr;
    throw new ToolExit(result.exitCode);
  }

  commit(): void {
    for (const kind of this.opened) {
      const file = this.files.get(kind);
      if (file?.changed === true) this.store(file, kind === 'shadow' || kind === 'gshadow');
    }
    this.files.clear();
    this.opened.clear();
    for (const event of this.events.splice(0)) this.host.publish(event);
  }

  delete(kind: FileKind): void { this.host.vfs.deleteFile(this.real(this.pathOf(kind))); }

  private store(file: RecordFile<{ name: string }>, secret: boolean): void {
    const { vfs } = this.host;
    const inode = vfs.resolveInode(file.path);
    const previous = vfs.readFile(file.path);
    const uid = inode?.uid ?? 0;
    const gid = inode?.gid ?? (secret ? this.group.locate('shadow')?.gid ?? 0 : 0);
    if (inode !== null && previous !== null) {
      const backup = `${file.path}-`;
      vfs.writeFile(backup, previous, uid, gid, 0o077);
      vfs.chown(backup, uid, gid);
      vfs.chmod(backup, inode.permissions);
    }
    vfs.writeFile(file.path, file.render(), uid, gid, 0o777 & ~(secret ? 0o440 : 0o644));
    if (inode === null) vfs.chown(file.path, uid, gid);
  }

  setting(name: string): string | null {
    return this.overrides.get(name) ?? loginDefsValue(this.host.vfs.readFile(this.real(IAM_PATHS.loginDefs)), name);
  }

  flag(name: string): boolean { return this.setting(name)?.toLowerCase() === 'yes'; }

  number(name: string, fallback: number): number {
    const value = this.setting(name);
    if (value === null) return fallback;
    const parsed = strtolWhole(value, 0);
    if (parsed !== null) return parsed;
    this.warn(`configuration error - cannot parse ${name} value: '${value}'`);
    return fallback;
  }

  override(assignment: string): void {
    const equals = assignment.indexOf('=');
    if (equals < 0) this.fail(E_BAD_ARG, '-K requires KEY=VALUE');
    const name = assignment.slice(0, equals);
    if (!LOGIN_DEFS_ITEMS.has(name)) {
      this.warn(`configuration error - unknown item '${name}' (notify administrator)`);
      this.fail(E_BAD_ARG);
    }
    this.overrides.set(name, assignment.slice(equals + 1));
  }

  today(): number { return Math.floor(this.host.nowMs() / DAY_MS); }

  dayNumber(text: string): number | null {
    if (text === '') return -1;
    if (/^-? *\d+$/.test(text)) return strtolWhole(text, 0);
    const parsed = parseGnuDate(text, { nowMs: this.host.nowMs(), zone: TimeZone.UTC });
    return parsed === null ? null : Math.floor((parsed + DAY_MS / 2) / DAY_MS);
  }

  groupByNameOrId(text: string): GroupRecord | undefined {
    const gid = strtolWhole(text);
    if (gid !== null && gid >= 0) return this.group.records.find((record) => record.gid === gid);
    return this.group.locate(text);
  }

  groupNames(list: string): string[] | null {
    if (list === '') return [];
    const found = list.split(',').map((name) => {
      const group = this.groupByNameOrId(name);
      if (group === undefined) this.complain(`group '${name}' does not exist`);
      return group?.name;
    });
    return found.includes(undefined) ? null : found as string[];
  }

  private newId(what: 'UID' | 'GID', used: ReadonlySet<number>, system: boolean, preferred: number | null): number | null {
    const least = system ? this.number(`SYS_${what}_MIN`, 101) : this.number(`${what}_MIN`, 1000);
    const regularLeast = this.number(`${what}_MIN`, 1000);
    const most = system ? this.number(`SYS_${what}_MAX`, regularLeast - 1) : this.number(`${what}_MAX`, 60000);
    if (most < least) {
      this.complain(system
        ? `Invalid configuration: SYS_${what}_MIN (${least}), ${what}_MIN (${regularLeast}), SYS_${what}_MAX (${most})`
        : `Invalid configuration: ${what}_MIN (${least}), ${what}_MAX (${most})`);
      return null;
    }
    if (preferred !== null && preferred >= (system ? 1 : least) && preferred <= most && !used.has(preferred)) return preferred;
    const inRange = [...used].filter((id) => id >= least && id <= most);
    if (system) {
      const lowest = Math.min(most + 1, ...inRange) - 1;
      for (let id = lowest < least ? most : lowest; id >= least; id--) if (!used.has(id)) return id;
      for (let id = most; id >= least; id--) if (!used.has(id)) return id;
    } else {
      const highest = Math.max(least - 1, ...inRange) + 1;
      for (let id = highest > most ? least : highest; id <= most; id++) if (!used.has(id)) return id;
      for (let id = least; id <= most; id++) if (!used.has(id)) return id;
    }
    this.complain(`Can't get unique ${what} (no more available ${what}s)`);
    this.log(`no more available ${what}s on the system`, 'warning');
    return null;
  }

  newUid(system: boolean): number | null {
    return this.newId('UID', new Set(this.passwd.records.map((record) => record.uid)), system, null);
  }

  newGid(system: boolean, preferred: number | null): number | null {
    return this.newId('GID', new Set(this.group.records.map((record) => record.gid)), system, preferred);
  }
}

const NO_INPUT: ToolInput = { answers: [], terminal: false };

export function runTool(program: string, host: ShadowToolHost, main: (session: AccountSession) => void, input: ToolInput = NO_INPUT): ShadowToolResult {
  const session = new AccountSession(program, host, input);
  try {
    main(session);
    return session.result(E_SUCCESS);
  } catch (exit) {
    if (exit instanceof ToolExit) return session.result(exit.status);
    if (exit instanceof AwaitedAnswer) return { ...session.result(E_SUCCESS), awaits: exit.question };
    throw exit;
  }
}

export function identifier(text: string): number | null {
  const value = strtolWhole(text);
  return value === null || value < 0 || value >= 0xffffffff ? null : value;
}

export function dateText(day: number): string {
  return day < 0 ? 'never' : new Date(day * DAY_MS).toISOString().slice(0, 10);
}

export const validField = (text: string): boolean => !/[:\n]/.test(text);

export const longOptions = (table: readonly (readonly [string, string, boolean])[]): LongOption[] =>
  table.map(([name, letter, takesArgument]) => ({ name, letter, takesArgument }));
