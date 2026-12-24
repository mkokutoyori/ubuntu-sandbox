import { END_OF_OPTIONS, GnuGetopt, type LongOption } from '../../audit/tools/GnuGetopt';
import { ExitSignal, ToolOutput, type ToolResult } from '../../audit/tools/AuditToolHost';
import type { LinuxUserManager } from '../../LinuxUserManager';
import type { VirtualFileSystem } from '../../VirtualFileSystem';
import type { TimeZone } from '@/network/core/time/TimeZone';
import { strtolWhole } from '@/network/core/CRuntime';
import { loginDefsValue } from '../fs/LoginDefs';
import { IAM_PATHS } from '../fs/IamPaths';
import { idWindow, windowRefusal, type IdKind, type NumberDefinition } from './IdAllocation';
import type { GroupEntry } from '../LinuxGroup';

export const E_SUCCESS = 0;
export const E_PW_UPDATE = 1;
export const E_USAGE = 2;
export const E_BAD_ARG = 3;
export const E_ID_IN_USE = 4;
export const E_NOTFOUND = 6;
export const E_BUSY = 8;
export const E_NAME_IN_USE = 9;
export const E_GRP_UPDATE = 10;
export const E_HOMEDIR = 12;
export const E_SUB_UID_UPDATE = 16;
export const E_SUB_GID_UPDATE = 18;

const NAME_MAX_LENGTH = 32;
const ID_NONE = 0xffffffff;

export interface LastlogStore {
  size(): number | null;
  readAt(offset: number, count: number): Uint8Array;
  writeAt(offset: number, bytes: Uint8Array): void;
}

export interface ShadowToolHost {
  readonly accounts: LinuxUserManager;
  readonly vfs: VirtualFileSystem;
  readonly lastlog: LastlogStore;
  readonly caller: { readonly name: string; readonly uid: number };
  readonly pid: number;
  readonly terminal: string | null;
  nowMs(): number;
  zone(): TimeZone | null;
  processOf(uid: number): number | null;
  typedLines(): readonly string[];
  runProgram(path: string, args: readonly string[]): string;
}

export type AccountFile = readonly [path: string, exitCode: number];

export const PASSWD_FILES: readonly AccountFile[] = [[IAM_PATHS.passwd, E_PW_UPDATE], [IAM_PATHS.shadow, E_PW_UPDATE]];
export const GROUP_FILES: readonly AccountFile[] = [[IAM_PATHS.group, E_GRP_UPDATE], [IAM_PATHS.gshadow, E_GRP_UPDATE]];
export const SUBUID_FILE: AccountFile = [IAM_PATHS.subuid, E_SUB_UID_UPDATE];
export const SUBGID_FILE: AccountFile = [IAM_PATHS.subgid, E_SUB_GID_UPDATE];

export const letter = (name: string, option: string, hasArg: 0 | 1 = 1): LongOption => ({ name, hasArg, val: option.charCodeAt(0) });

export class ShadowRun {
  readonly out = new ToolOutput();
  private readonly overrides = new Map<string, string>();

  constructor(readonly program: string, readonly host: ShadowToolHost, private readonly usageText: string, private readonly setuid = false) {}

  exit(code: number): never {
    throw new ExitSignal(code);
  }

  usage(code: number): never {
    if (code === E_SUCCESS) this.out.printf(this.usageText); else this.out.eprintf(this.usageText);
    return this.exit(code);
  }

  complain(message: string): void {
    this.out.eprintf(`${this.program}: ${message}\n`);
  }

  fail(code: number, message: string): never {
    this.complain(message);
    return this.exit(code);
  }

  misuse(message: string): never {
    this.complain(message);
    return this.usage(E_USAGE);
  }

  onlyWith(option: string, required: string): never {
    return this.misuse(`${option} flag is only allowed with the ${required} flag`);
  }

  log(message: string): void {
    this.host.accounts.logShadowTool(this.program, message);
  }

  parse(argv: readonly string[], optstring: string, longOptions: readonly LongOption[], take: (option: string, value: string) => void): string[] {
    const getopt = new GnuGetopt([this.program, ...argv], optstring, longOptions, { program: this.program, write: (text) => this.out.eprintf(text) });
    for (;;) {
      const { code, optarg } = getopt.next();
      if (code === END_OF_OPTIONS) return getopt.argv.slice(getopt.optind);
      take(String.fromCharCode(code), optarg ?? '');
    }
  }

  define(setting: string): void {
    const equals = setting.indexOf('=');
    if (equals < 0) this.fail(E_BAD_ARG, '-K requires KEY=VALUE');
    const key = setting.slice(0, equals);
    if (!KNOWN_DEFINITIONS.has(key)) {
      this.out.eprintf(`configuration error - unknown item '${key}' (notify administrator)\n`);
      this.log(`unknown configuration item \`${key}'`);
      this.exit(E_BAD_ARG);
    }
    this.overrides.set(key, setting.slice(equals + 1));
  }

  definition(key: string): string | null {
    return this.overrides.get(key) ?? loginDefsValue(this.host.vfs.readFile(IAM_PATHS.loginDefs), key);
  }

  numberDefinition(key: string, fallback: number): number {
    const text = this.definition(key);
    const value = text === null ? null : strtolWhole(text, 0);
    return value ?? fallback;
  }

  readonly numbers: NumberDefinition = (key, fallback) => this.numberDefinition(key, fallback);

  newId(kind: IdKind, system: boolean, preferred?: number): number | null {
    const window = idWindow(kind, system, this.numbers);
    const refusal = windowRefusal(kind, system, window, this.numbers);
    if (refusal !== null) {
      this.complain(refusal);
      return null;
    }
    const id = this.host.accounts.freeId(kind, system, window, preferred);
    if (id === null) {
      this.complain(`Can't get unique ${kind} (no more available ${kind}s)`);
      this.log(`no more available ${kind}s on the system`);
    }
    return id;
  }

  booleanDefinition(key: string): boolean {
    return this.definition(key)?.toLowerCase() === 'yes';
  }

  lock(files: readonly AccountFile[]): void {
    if (this.host.caller.uid !== 0 && !this.setuid) {
      this.complain('Permission denied.');
      this.fail(files[0][1], `cannot lock ${files[0][0]}; try again later.`);
    }
    for (const [path, code] of files) {
      const refused = this.host.accounts.accountFileRefusal(this.program, path, this.host.pid);
      if (refused === null) continue;
      this.out.eprintf(`${refused}\n`);
      this.exit(code);
    }
  }

  groupNamed(text: string): GroupEntry | undefined {
    const gid = parseId(text);
    return gid === null ? this.host.accounts.getGroup(text) : this.host.accounts.getGroupByGid(gid);
  }

  groupList(list: string): string[] {
    const names: string[] = [];
    let missing = false;
    for (const text of list === '' ? [] : list.split(',')) {
      const group = this.groupNamed(text);
      if (group === undefined) {
        this.complain(`group '${text}' does not exist`);
        missing = true;
      } else {
        names.push(group.name);
      }
    }
    if (missing) this.exit(E_NOTFOUND);
    return names;
  }

  refuseIfBusy(name: string, uid: number): boolean {
    const pid = this.host.processOf(uid);
    if (pid === null) return false;
    this.complain(`user ${name} is currently used by process ${pid}`);
    return true;
  }
}

const KNOWN_DEFINITIONS: ReadonlySet<string> = new Set([
  'CHFN_RESTRICT', 'CONSOLE_GROUPS', 'CONSOLE', 'CREATE_HOME', 'DEFAULT_HOME', 'ENCRYPT_METHOD', 'ENV_PATH', 'ENV_SUPATH',
  'ERASECHAR', 'FAIL_DELAY', 'FAKE_SHELL', 'GID_MAX', 'GID_MIN', 'HOME_MODE', 'HUSHLOGIN_FILE', 'KILLCHAR', 'LASTLOG_UID_MAX',
  'LOGIN_RETRIES', 'LOGIN_TIMEOUT', 'LOG_OK_LOGINS', 'LOG_UNKFAIL_ENAB', 'MAIL_DIR', 'MAIL_FILE', 'MAX_MEMBERS_PER_GROUP',
  'PASS_MAX_DAYS', 'PASS_MIN_DAYS', 'PASS_WARN_AGE', 'SHA_CRYPT_MAX_ROUNDS', 'SHA_CRYPT_MIN_ROUNDS', 'SUB_GID_COUNT',
  'SUB_GID_MAX', 'SUB_GID_MIN', 'SUB_UID_COUNT', 'SUB_UID_MAX', 'SUB_UID_MIN', 'SULOG_FILE', 'SU_NAME', 'SYS_GID_MAX',
  'SYS_GID_MIN', 'SYS_UID_MAX', 'SYS_UID_MIN', 'TTYGROUP', 'TTYPERM', 'TTYTYPE_FILE', 'UID_MAX', 'UID_MIN', 'UMASK',
  'USERDEL_CMD', 'USERGROUPS_ENAB', 'SYSLOG_SG_ENAB', 'SYSLOG_SU_ENAB', 'FORCE_SHADOW',
]);

interface DirectoryFlag { readonly long: string; readonly short: string }

function directoryFlag(run: ShadowRun, argv: readonly string[], flag: DirectoryFlag): string | null {
  let found: string | null = null;
  for (let index = 0; index < argv.length; index++) {
    if (argv[index] !== flag.long && argv[index] !== flag.short) continue;
    if (found !== null) run.fail(E_BAD_ARG, `multiple ${flag.long} options`);
    if (index + 1 === argv.length) run.fail(E_BAD_ARG, `option '${argv[index]}' requires an argument`);
    found = argv[index + 1];
  }
  return found;
}

function enterRoot(run: ShadowRun, directory: string): never {
  if (!directory.startsWith('/')) run.fail(E_BAD_ARG, `invalid chroot path '${directory}'`);
  const inode = run.host.vfs.resolveInode(directory);
  if (inode === null) run.fail(E_BAD_ARG, `cannot access chroot directory ${directory}: No such file or directory`);
  if (inode.type !== 'directory') run.fail(E_BAD_ARG, `cannot chdir to chroot directory ${directory}: Not a directory`);
  return run.fail(E_BAD_ARG, `unable to chroot to directory ${directory}: Operation not supported`);
}

function usePrefix(run: ShadowRun, prefix: string): void {
  if (prefix === '' || prefix === '/') return;
  run.fail(E_PW_UPDATE, `cannot open ${prefix}/${IAM_PATHS.passwd}`);
}

export interface ShadowTool {
  readonly program: string;
  readonly usage: string;
  readonly rootOption: '-R' | '-Q';
  readonly takesPrefix: boolean;
  readonly setuid?: boolean;
  main(run: ShadowRun, argv: string[]): void;
}

export function runShadowTool(tool: ShadowTool, host: ShadowToolHost, argv: string[]): ToolResult {
  const run = new ShadowRun(tool.program, host, tool.usage, tool.setuid);
  let exitCode = E_SUCCESS;
  try {
    const root = directoryFlag(run, argv, { long: '--root', short: tool.rootOption });
    if (root !== null) enterRoot(run, root);
    const prefix = tool.takesPrefix ? directoryFlag(run, argv, { long: '--prefix', short: '-P' }) : null;
    if (prefix !== null) usePrefix(run, prefix);
    host.accounts.runningAs(host.pid, () => tool.main(run, argv));
  } catch (signal) {
    if (!(signal instanceof ExitSignal)) throw signal;
    exitCode = signal.code;
  }
  return { stdout: run.out.stdout, stderr: run.out.stderr, exitCode, interleaved: run.out.interleaved };
}

export function isValidAccountName(name: string): boolean {
  return name.length <= NAME_MAX_LENGTH && /^[^-~+:,\s][^:,\s]*$/.test(name);
}

export function parseId(text: string): number | null {
  const value = strtolWhole(text, 10);
  return value !== null && value >= 0 && value <= ID_NONE ? value : null;
}

export function parseUsableId(text: string): number | null {
  const id = parseId(text);
  return id === ID_NONE ? null : id;
}

export const isValidField = (text: string): boolean => !/[:\n]/.test(text);
