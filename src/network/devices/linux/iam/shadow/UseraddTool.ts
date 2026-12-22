import { IAM_PATHS } from '../fs/IamPaths';
import {
  readUseraddDefaults, renderUseraddDefaults, withUseraddDefaults, type UseraddDefaults,
} from '../fs/UseraddDefaults';
import { USERADD_USAGE } from './ShadowUsage';
import { NO_DATE, strtoday } from './ShadowDates';
import { copySkeleton, resetLastlogRecord } from './AccountRemains';
import { delegatesSubordinates, nextSubordinateRange } from './SubordinateGrant';
import {
  E_BAD_ARG, E_GRP_UPDATE, E_HOMEDIR, E_ID_IN_USE, E_NAME_IN_USE, E_NOTFOUND, E_PW_UPDATE, E_SUB_GID_UPDATE, E_SUB_UID_UPDATE, E_SUCCESS, E_USAGE,
  SUBGID_FILE, SUBUID_FILE, isValidAccountName, isValidField, letter, parseUsableId,
  type ShadowRun, type ShadowTool,
} from './ShadowToolKit';
import { NO_AGING, type AccountAging } from '../../LinuxUserManager';
import { ExitSignal } from '../../audit/tools/AuditToolHost';
import { strtolWhole } from '@/network/core/CRuntime';
import { createMailbox } from '@/network/smtp/localDelivery';
import type { IdRange } from '../fs/SubordinateIds';
import type { IdKind } from './IdAllocation';

const BAD_NAMES = '\u0001';

const LONG_OPTIONS = [
  letter('base-dir', 'b'), letter('badnames', BAD_NAMES, 0), letter('comment', 'c'), letter('home-dir', 'd'), letter('defaults', 'D', 0),
  letter('expiredate', 'e'), letter('inactive', 'f'), letter('gid', 'g'), letter('groups', 'G'), letter('help', 'h', 0), letter('skel', 'k'),
  letter('key', 'K'), letter('no-log-init', 'l', 0), letter('create-home', 'm', 0), letter('no-create-home', 'M', 0),
  letter('no-user-group', 'N', 0), letter('non-unique', 'o', 0), letter('password', 'p'), letter('system', 'r', 0), letter('root', 'R'),
  letter('prefix', 'P'), letter('shell', 's'), letter('uid', 'u'), letter('user-group', 'U', 0), letter('selinux-user', 'Z'),
];

interface Request {
  readonly given: Set<string>;
  readonly defaults: UseraddDefaults;
  comment: string;
  password: string;
  home?: string;
  expire?: number;
  gid?: number;
  uid?: number;
  groups: string[];
}

function loadDefaults(run: ShadowRun): UseraddDefaults {
  const ignore = (key: string, problem: string): null => {
    run.complain(problem);
    run.complain(`the ${key}= configuration in ${IAM_PATHS.useraddDefaults} will be ignored`);
    return null;
  };
  return readUseraddDefaults(run.host.vfs.readFile(IAM_PATHS.useraddDefaults), (name, value) => {
    if (name === 'group') {
      const group = run.groupNamed(value);
      return group === undefined ? ignore('GROUP', `group '${value}' does not exist`) : String(group.gid);
    }
    if (name === 'inactive') return isInactivity(value) ? value : ignore('INACTIVE', `invalid numeric argument '${value}'`);
    return value;
  });
}

function isInactivity(value: string): boolean {
  const days = strtolWhole(value, 0);
  return days !== null && days >= -1;
}

function absolute(run: ShadowRun, value: string, what: string): string {
  return isValidField(value) && value.startsWith('/') ? value : run.fail(E_BAD_ARG, `invalid ${what} '${value}'`);
}

function checkedShell(run: ShadowRun, shell: string): string {
  if (!isValidField(shell) || !/^([/*]|$)/.test(shell)) run.fail(E_BAD_ARG, `invalid shell '${shell}'`);
  if (shell === '' || shell.startsWith('*') || shell === '/sbin/nologin') return shell;
  const inode = run.host.vfs.resolveInode(shell);
  if (inode === null || inode.type === 'directory' || (inode.permissions & 0o111) === 0) {
    run.complain(`Warning: missing or non-executable shell '${shell}'`);
  }
  return shell;
}

function takeOption(run: ShadowRun, request: Request, option: string, value: string): void {
  const { defaults, given } = request;
  switch (option) {
    case 'b': defaults.home = absolute(run, value, 'base directory'); break;
    case 'c': request.comment = isValidField(value) ? value : run.fail(E_BAD_ARG, `invalid comment '${value}'`); break;
    case 'd': request.home = absolute(run, value, 'home directory'); break;
    case 'D': if (given.size > 0) run.usage(E_USAGE); break;
    case 'e':
      request.expire = strtoday(value, run.host);
      if (request.expire < NO_DATE) run.fail(E_BAD_ARG, `invalid date '${value}'`);
      if (given.has('D')) defaults.expire = value;
      break;
    case 'f':
      if (!isInactivity(value)) run.fail(E_BAD_ARG, `invalid numeric argument '${value}'`);
      defaults.inactive = value;
      break;
    case 'g': {
      const group = run.groupNamed(value) ?? run.fail(E_NOTFOUND, `group '${value}' does not exist`);
      if (given.has('D')) defaults.group = String(group.gid); else request.gid = group.gid;
      break;
    }
    case 'G': request.groups = run.groupList(value); break;
    case 'h': run.usage(E_SUCCESS); break;
    case 'k': defaults.skel = value; break;
    case 'K': case 'O': run.define(value); return;
    case 'p': request.password = isValidField(value) ? value : run.fail(E_BAD_ARG, `invalid field '${value}'`); break;
    case 's': defaults.shell = checkedShell(run, value); break;
    case 'u': request.uid = parseUsableId(value) ?? run.fail(E_BAD_ARG, `invalid user ID '${value}'`); break;
    case 'Z': run.fail(E_BAD_ARG, '-Z requires SELinux enabled kernel'); break;
    case BAD_NAMES: case 'l': case 'm': case 'M': case 'N': case 'o': case 'P': case 'r': case 'R': case 'U': break;
    default: run.usage(E_USAGE);
  }
  given.add(option);
}

function readRequest(run: ShadowRun, argv: string[]): { request: Request; name: string | null } {
  const request: Request = { given: new Set(), defaults: loadDefaults(run), comment: '', password: '!', groups: [] };
  const { given } = request;
  const operands = run.parse(argv, 'b:c:d:De:f:g:G:hk:O:K:lmMNop:rR:P:s:u:UZ:', LONG_OPTIONS, (option, value) => takeOption(run, request, option, value));
  if (!given.has('g') && !given.has('N') && !given.has('U') && run.booleanDefinition('USERGROUPS_ENAB')) given.add('U');
  if (given.has('o') && !given.has('u')) run.onlyWith('-o', '-u');
  if (given.has('k') && !given.has('m')) run.onlyWith('-k', '-m');
  for (const [one, other] of [['U', 'g'], ['U', 'N'], ['m', 'M']]) {
    if (given.has(one) && given.has(other)) run.misuse(`options -${one} and -${other} conflict`);
  }
  if (given.has('D')) {
    if (operands.length > 0 || ['u', 'G', 'd', 'c', 'm'].some((option) => given.has(option))) run.usage(E_USAGE);
    return { request, name: null };
  }
  if (operands.length !== 1) run.usage(E_USAGE);
  const [name] = operands;
  if (!given.has(BAD_NAMES) && !isValidAccountName(name)) run.fail(E_BAD_ARG, `invalid user name '${name}'`);
  return { request, name };
}

function changeDefaults(run: ShadowRun, defaults: UseraddDefaults): void {
  const path = IAM_PATHS.useraddDefaults;
  const { vfs } = run.host;
  const previous = vfs.readFile(path);
  const next = withUseraddDefaults(previous, defaults);
  if (previous !== null) vfs.writeFile(`${path}-`, previous, 0, 0, 0o022);
  vfs.writeFile(path, next, 0, 0, 0o022);
  run.log(`useradd defaults: GROUP=${defaults.group}, HOME=${defaults.home}, SHELL=${defaults.shell}, INACTIVE=${defaults.inactive}, `
    + `EXPIRE=${defaults.expire}, SKEL=${defaults.skel}, CREATE_MAIL_SPOOL=${defaults.createMailSpool}`);
}

function agingOf(run: ShadowRun, request: Request): AccountAging {
  return {
    minDays: run.numberDefinition('PASS_MIN_DAYS', -1),
    maxDays: run.numberDefinition('PASS_MAX_DAYS', -1),
    warnDays: run.numberDefinition('PASS_WARN_AGE', -1),
    inactiveDays: strtolWhole(request.defaults.inactive, 0) ?? -1,
    expireDate: request.expire ?? Math.max(strtoday(request.defaults.expire, run.host), NO_DATE),
  };
}

function createHome(run: ShadowRun, home: string, owner: { uid: number; gid: number }): void {
  const { vfs } = run.host;
  let path = '';
  for (const part of home.split('/').filter(Boolean)) {
    path += `/${part}`;
    if (vfs.exists(path)) continue;
    const refused = vfs.mayCreate(path);
    if (refused !== null) run.fail(E_HOMEDIR, `cannot create directory ${path}`);
    vfs.mkdirp(path, 0o755, 0, 0);
  }
  vfs.chown(home, owner.uid, owner.gid);
  vfs.chmod(home, run.numberDefinition('HOME_MODE', 0o777 & ~run.numberDefinition('UMASK', 0o022)));
}

function createMail(run: ShadowRun, request: Request, name: string, owner: { uid: number; gid: number }): void {
  if (request.defaults.createMailSpool.toLowerCase() !== 'yes') return;
  const { vfs } = run.host;
  const mailbox = `${run.definition('MAIL_DIR') ?? IAM_PATHS.mailSpoolDir}/${name}`;
  if (vfs.exists(mailbox)) {
    run.out.eprintf('Creating mailbox file: File exists\n');
    return;
  }
  if (run.host.accounts.getGroup('mail') === undefined) run.out.eprintf("Group 'mail' not found. Creating the user mailbox file with 0600 mode.\n");
  if (!createMailbox(vfs, mailbox, owner)) run.out.eprintf('Creating mailbox file: No such file or directory\n');
}

function subordinateRange(run: ShadowRun, path: string, kind: IdKind, code: number): IdRange | undefined {
  const text = run.host.vfs.readFile(path);
  if (text === null) return undefined;
  const { range, refusal, exhausted } = nextSubordinateRange(text, kind, run.numbers);
  if (range !== undefined) return range;
  run.complain(refusal!);
  if (exhausted) run.log(`no more available subordinate ${kind}s on the system`);
  return run.fail(code, `can't create subordinate ${kind === 'UID' ? 'user' : 'group'} IDs`);
}

function createUser(run: ShadowRun, request: Request, name: string): void {
  const { accounts, vfs, terminal } = run.host;
  const { given, defaults } = request;
  const ownGroup = given.has('U');
  if (accounts.getUser(name) !== undefined) run.fail(E_NAME_IN_USE, `user '${name}' already exists`);
  if (ownGroup && accounts.getGroup(name) !== undefined) {
    run.fail(E_NAME_IN_USE, `group ${name} exists - if you want to add this user to that group, use -g.`);
  }
  const system = given.has('r');
  const delegated = !system && delegatesSubordinates(request.uid ?? 0, run.numbers);
  const updatesGroups = ownGroup || request.groups.length > 0;
  run.lock([
    [IAM_PATHS.passwd, E_PW_UPDATE],
    ...(updatesGroups ? [[IAM_PATHS.group, E_GRP_UPDATE], [IAM_PATHS.gshadow, E_GRP_UPDATE]] as const : []),
    ...(delegated && vfs.exists(IAM_PATHS.subuid) ? [SUBUID_FILE] : []),
    ...(delegated && vfs.exists(IAM_PATHS.subgid) ? [SUBGID_FILE] : []),
    [IAM_PATHS.shadow, E_PW_UPDATE],
  ]);
  if (request.uid !== undefined && !given.has('o') && accounts.getUserByUid(request.uid) !== undefined) {
    run.fail(E_ID_IN_USE, `UID ${request.uid} is not unique`);
  }
  const uid = request.uid ?? run.newId('UID', system) ?? run.fail(E_ID_IN_USE, "can't create user");
  const shared = accounts.getUserByUid(uid) !== undefined;
  let gid = request.gid ?? Number(defaults.group);
  if (ownGroup) {
    gid = run.newId('GID', system, uid) ?? run.fail(E_ID_IN_USE, "can't create group");
    accounts.createGroup('useradd', { name, gid, system });
  }
  const home = request.home ?? `${defaults.home}/${name}`;
  const wantsHome = !given.has('M') && (given.has('m') || (!system && run.booleanDefinition('CREATE_HOME')));
  const homeCreated = wantsHome && !vfs.exists(home);
  accounts.createAccount({
    username: name, uid, gid, home, system, terminal, homeCreated,
    shell: defaults.shell,
    comment: request.comment,
    password: request.password,
    nonUnique: given.has('o'),
    aging: system ? NO_AGING : agingOf(run, request),
    groups: request.groups,
    subordinateUids: delegated ? subordinateRange(run, IAM_PATHS.subuid, 'UID', E_SUB_UID_UPDATE) : undefined,
    subordinateGids: delegated ? subordinateRange(run, IAM_PATHS.subgid, 'GID', E_SUB_GID_UPDATE) : undefined,
    privateGroupCreated: ownGroup,
  });
  if (!given.has('l') && !shared) resetLastlogRecord(run, uid);
  if (homeCreated) {
    createHome(run, home, { uid, gid });
    copySkeleton(vfs, defaults.skel, home, { uid, gid });
  } else if (wantsHome) {
    run.complain(`warning: the home directory ${home} already exists.\n${run.program}: Not copying any file from skel directory into it.`);
  }
  if (!system) createMail(run, request, name, { uid, gid });
}

function main(run: ShadowRun, argv: string[]): void {
  const { request, name } = readRequest(run, argv);
  const { given, defaults } = request;
  if (name === null) {
    if (['g', 'b', 'f', 'e', 's'].some((option) => given.has(option))) changeDefaults(run, defaults);
    else run.out.printf(renderUseraddDefaults(defaults));
    return;
  }
  try {
    createUser(run, request, name);
  } catch (signal) {
    if (signal instanceof ExitSignal) run.log(`failed adding user '${name}', data deleted`);
    throw signal;
  }
}

export const useraddTool: ShadowTool = { program: 'useradd', usage: USERADD_USAGE, rootOption: '-R', takesPrefix: true, main };
