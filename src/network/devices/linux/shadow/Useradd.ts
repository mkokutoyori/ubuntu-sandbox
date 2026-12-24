import { strtolWhole } from '@/network/core/CRuntime';
import { IAM_PATHS } from '../iam/fs/IamPaths';
import { isValidName, NAME_MAX_LENGTH, SHADOW_PASSWD_STRING, withMember } from './AccountRecords';
import {
  AccountSession, E_BAD_ARG, E_USAGE, identifier, longOptions, runTool, validField, type OptionSeen, type ShadowToolHost, type ShadowToolResult,
} from './AccountSession';
import { copyTree } from './AccountTrees';
import { addRange, newSubordinateRange } from './SubordinateIds';

const PROGRAM = 'useradd';
const E_PW_UPDATE = 1;
const E_UID_IN_USE = 4;
const E_NOTFOUND = 6;
const E_NAME_IN_USE = 9;
const E_GRP_UPDATE = 10;
const E_HOMEDIR = 12;
const E_SUB_UID_UPDATE = 16;
const E_SUB_GID_UPDATE = 18;

export const USERADD_USAGE = `${[
  `Usage: ${PROGRAM} [options] LOGIN`, `       ${PROGRAM} -D`, `       ${PROGRAM} -D [options]`, '', 'Options:',
  '      --badnames                do not check for bad names',
  '  -b, --base-dir BASE_DIR       base directory for the home directory of the',
  '                                new account',
  '  -c, --comment COMMENT         GECOS field of the new account',
  '  -d, --home-dir HOME_DIR       home directory of the new account',
  '  -D, --defaults                print or change default useradd configuration',
  '  -e, --expiredate EXPIRE_DATE  expiration date of the new account',
  '  -f, --inactive INACTIVE       password inactivity period of the new account',
  '  -g, --gid GROUP               name or ID of the primary group of the new',
  '                                account',
  '  -G, --groups GROUPS           list of supplementary groups of the new',
  '                                account',
  '  -h, --help                    display this help message and exit',
  '  -k, --skel SKEL_DIR           use this alternative skeleton directory',
  '  -K, --key KEY=VALUE           override /etc/login.defs defaults',
  '  -l, --no-log-init             do not add the user to the lastlog and',
  '                                faillog databases',
  "  -m, --create-home             create the user's home directory",
  "  -M, --no-create-home          do not create the user's home directory",
  '  -N, --no-user-group           do not create a group with the same name as',
  '                                the user',
  '  -o, --non-unique              allow to create users with duplicate',
  '                                (non-unique) UID',
  '  -p, --password PASSWORD       encrypted password of the new account',
  '  -r, --system                  create a system account',
  '  -R, --root CHROOT_DIR         directory to chroot into',
  '  -P, --prefix PREFIX_DIR       prefix directory where are located the /etc/* files',
  '  -s, --shell SHELL             login shell of the new account',
  '  -u, --uid UID                 user ID of the new account',
  '  -U, --user-group              create a group with the same name as the user',
  '  -Z, --selinux-user SEUSER     use a specific SEUSER for the SELinux user mapping',
  '      --extrausers              Use the extra users database', '',
].join('\n')}\n`;

const BAD_NAMES = '\u0002';
const EXTRAUSERS = '\u0003';

const LONG = longOptions([
  ['base-dir', 'b', true], ['badnames', BAD_NAMES, false], ['comment', 'c', true], ['home-dir', 'd', true],
  ['defaults', 'D', false], ['expiredate', 'e', true], ['inactive', 'f', true], ['gid', 'g', true], ['groups', 'G', true], ['help', 'h', false],
  ['skel', 'k', true], ['key', 'K', true], ['no-log-init', 'l', false], ['create-home', 'm', false], ['no-create-home', 'M', false],
  ['no-user-group', 'N', false], ['non-unique', 'o', false], ['password', 'p', true], ['system', 'r', false], ['root', 'R', true], ['prefix', 'P', true],
  ['shell', 's', true], ['uid', 'u', true], ['user-group', 'U', false], ['selinux-user', 'Z', true], ['extrausers', EXTRAUSERS, false],
]);

interface Defaults { group: number; home: string; inactive: number; expire: string; shell: string; skel: string; mailSpool: string }

const DEFAULT_KEYS = ['GROUP', 'HOME', 'INACTIVE', 'EXPIRE', 'SHELL', 'SKEL', 'CREATE_MAIL_SPOOL'] as const;

function readDefaults(session: AccountSession): Defaults {
  const defaults: Defaults = { group: 100, home: '/home', inactive: -1, expire: '', shell: '', skel: IAM_PATHS.skel, mailSpool: 'no' };
  const shown = session.shown(IAM_PATHS.useraddDefaults);
  for (const line of (session.host.vfs.readFile(session.real(IAM_PATHS.useraddDefaults)) ?? '').split('\n')) {
    const equals = line.indexOf('=');
    if (equals < 0) continue;
    const value = line.slice(equals + 1);
    if (line.startsWith('GROUP=')) {
      const group = session.groupByNameOrId(value);
      if (group === undefined) {
        session.complain(`group '${value}' does not exist`);
        session.complain(`the GROUP= configuration in ${shown} will be ignored`);
      } else defaults.group = group.gid;
    } else if (line.startsWith('HOME=')) defaults.home = value;
    else if (line.startsWith('SHELL=')) defaults.shell = value;
    else if (line.startsWith('INACTIVE=')) {
      const days = strtolWhole(value, 0);
      if (days === null || days < -1) {
        session.complain(`invalid numeric argument '${value}'`);
        session.complain(`the INACTIVE= configuration in ${shown} will be ignored`);
        defaults.inactive = -1;
      } else defaults.inactive = days;
    } else if (line.startsWith('EXPIRE=')) defaults.expire = value;
    else if (line.startsWith('SKEL=')) defaults.skel = value === '' ? IAM_PATHS.skel : value;
    else if (line.startsWith('CREATE_MAIL_SPOOL=')) defaults.mailSpool = value === '' ? 'no' : value;
  }
  return defaults;
}

function defaultValues(defaults: Defaults): Record<(typeof DEFAULT_KEYS)[number], string> {
  return {
    GROUP: String(defaults.group), HOME: defaults.home, INACTIVE: String(defaults.inactive), EXPIRE: defaults.expire,
    SHELL: defaults.shell, SKEL: defaults.skel, CREATE_MAIL_SPOOL: defaults.mailSpool,
  };
}

function writeDefaults(session: AccountSession, defaults: Defaults): void {
  const path = session.real(IAM_PATHS.useraddDefaults);
  const { vfs } = session.host;
  const values = defaultValues(defaults);
  const previous = vfs.readFile(path);
  const lines = previous === null ? ['# useradd defaults file'] : previous.replace(/\n$/, '').split('\n');
  const written = new Set<string>();
  const next = lines.map((line) => {
    const key = DEFAULT_KEYS.find((name) => line.startsWith(`${name}=`) && !written.has(name));
    if (key === undefined) return line;
    written.add(key);
    return `${key}=${values[key]}`;
  });
  next.push(...DEFAULT_KEYS.filter((key) => !written.has(key)).map((key) => `${key}=${values[key]}`));
  if (session.host.caller().uid !== 0) session.fail(E_PW_UPDATE, 'cannot create new defaults file');
  if (previous !== null) vfs.writeFile(`${path}-`, previous, 0, 0, 0o022);
  vfs.writeFile(path, `${next.join('\n')}\n`, 0, 0, 0o022);
  session.log(`useradd defaults: GROUP=${values.GROUP}, HOME=${values.HOME}, SHELL=${values.SHELL}, INACTIVE=${values.INACTIVE}, EXPIRE=${values.EXPIRE}, SKEL=${values.SKEL}, CREATE_MAIL_SPOOL=${values.CREATE_MAIL_SPOOL}`);
}

interface Request {
  flags: Set<string>;
  comment: string;
  home: string | null;
  expire: number | null;
  gid: number | null;
  groups: string[];
  password: string;
  shell: string | null;
  uid: number | null;
}

function shellIsRunnable(session: AccountSession, shell: string): boolean {
  const inode = session.host.vfs.resolveInode(session.real(shell));
  return inode !== null && inode.type !== 'directory' && (inode.permissions & 0o111) !== 0;
}

function readOptions(session: AccountSession, seen: readonly OptionSeen[], defaults: Defaults, usage: (status: number) => never): Request {
  const request: Request = { flags: new Set(), comment: '', home: null, expire: null, gid: null, groups: [], password: '!', shell: null, uid: null };
  const shadowed = session.present('shadow');
  seen.forEach(({ letter, argument }, index) => {
    switch (letter) {
      case 'b':
        if (!validField(argument) || !argument.startsWith('/')) session.fail(E_BAD_ARG, `invalid base directory '${argument}'`);
        defaults.home = argument;
        break;
      case 'c':
        if (!validField(argument)) session.fail(E_BAD_ARG, `invalid comment '${argument}'`);
        request.comment = argument;
        break;
      case 'd':
        if (!validField(argument) || !argument.startsWith('/')) session.fail(E_BAD_ARG, `invalid home directory '${argument}'`);
        request.home = argument;
        break;
      case 'D':
        if (index > 0) usage(E_USAGE);
        break;
      case 'e': {
        const day = session.dayNumber(argument);
        if (day === null || day < -1) session.fail(E_BAD_ARG, `invalid date '${argument}'`);
        if (day !== -1 && !shadowed) session.fail(E_USAGE, 'shadow passwords required for -e');
        if (request.flags.has('D')) defaults.expire = argument;
        request.expire = day;
        break;
      }
      case 'f': {
        const days = strtolWhole(argument, 0);
        if (days === null || days < -1) session.fail(E_BAD_ARG, `invalid numeric argument '${argument}'`);
        if (days !== -1 && !shadowed) session.fail(E_USAGE, 'shadow passwords required for -f');
        defaults.inactive = days;
        break;
      }
      case 'g': {
        const group = session.groupByNameOrId(argument);
        if (group === undefined) session.fail(E_NOTFOUND, `group '${argument}' does not exist`);
        if (request.flags.has('D')) defaults.group = group.gid;
        else request.gid = group.gid;
        break;
      }
      case 'G': {
        const groups = session.groupNames(argument);
        if (groups === null) session.fail(E_NOTFOUND);
        request.groups = groups;
        break;
      }
      case 'h': usage(0);
        break;
      case 'k': defaults.skel = argument;
        break;
      case 'K': session.override(argument);
        break;
      case 'p':
        if (!validField(argument)) session.fail(E_BAD_ARG, `invalid field '${argument}'`);
        request.password = argument;
        break;
      case 's':
        if (!validField(argument) || !/^(?:$|[/*])/.test(argument)) session.fail(E_BAD_ARG, `invalid shell '${argument}'`);
        if (argument.startsWith('/') && argument !== '/sbin/nologin' && !shellIsRunnable(session, argument)) {
          session.complain(`Warning: missing or non-executable shell '${argument}'`);
        }
        request.shell = argument;
        defaults.shell = argument;
        break;
      case 'u': {
        const uid = identifier(argument);
        if (uid === null) session.fail(E_BAD_ARG, `invalid user ID '${argument}'`);
        request.uid = uid;
        break;
      }
      case 'Z': session.fail(E_BAD_ARG, session.isPrefixed ? '-Z cannot be used with --prefix' : '-Z requires SELinux enabled kernel');
        break;
      case EXTRAUSERS: session.useExtraUsers();
        break;
      default:
    }
    request.flags.add(letter);
  });
  session.settleOptions();
  return request;
}

function refuseConflicts(session: AccountSession, flags: ReadonlySet<string>, usage: (status: number) => never): void {
  const refuse = (text: string): never => { session.complain(text); return usage(E_USAGE); };
  if (flags.has('o') && !flags.has('u')) refuse('-o flag is only allowed with the -u flag');
  if (flags.has('k') && !flags.has('m')) refuse('-k flag is only allowed with the -m flag');
  if (flags.has('U') && flags.has('g')) refuse('options -U and -g conflict');
  if (flags.has('U') && flags.has('N')) refuse('options -U and -N conflict');
  if (flags.has('m') && flags.has('M')) refuse('options -m and -M conflict');
}

function createHome(session: AccountSession, home: string, uid: number, gid: number, skel: string): boolean {
  const { vfs } = session.host;
  const path = session.real(home);
  if (vfs.exists(path)) {
    session.warn(`${PROGRAM}: warning: the home directory ${home} already exists.\n${PROGRAM}: Not copying any file from skel directory into it.`);
    return false;
  }
  if (!vfs.mkdirp(path, 0o755, 0, 0)) session.fail(E_HOMEDIR, `cannot create directory ${path}`);
  vfs.chown(path, uid, gid);
  vfs.chmod(path, session.number('HOME_MODE', 0o777 & ~session.number('UMASK', 0o022)));
  copyTree(vfs, session.real(skel), path, { uid, gid });
  return true;
}

function createMail(session: AccountSession, name: string, uid: number, gid: number): void {
  const mailbox = session.real(`${session.setting('MAIL_DIR') ?? IAM_PATHS.mailSpoolDir}/${name}`);
  if (session.host.vfs.exists(mailbox)) session.warn('Creating mailbox file: File exists');
  else session.host.createMailbox(mailbox, uid, gid);
}

function main(session: AccountSession, args: readonly string[]): void {
  const usage = (status: number): never => session.usage(status, USERADD_USAGE);
  const { seen, operands } = session.options(args, 'b:c:d:De:f:g:G:hk:K:lmMNop:rR:P:s:u:UZ:', LONG, usage);
  session.applyRoots(seen);
  const defaults = readDefaults(session);
  const request = readOptions(session, seen, defaults, usage);
  const { flags } = request;
  if (!flags.has('g') && !flags.has('N') && session.flag('USERGROUPS_ENAB')) flags.add('U');
  refuseConflicts(session, flags, usage);
  if (flags.has('D')) {
    if (operands.length > 0 || ['u', 'G', 'd', 'c', 'm'].some((letter) => flags.has(letter))) usage(E_USAGE);
    if (['g', 'b', 'f', 'e', 's'].some((letter) => flags.has(letter))) writeDefaults(session, defaults);
    else for (const [key, value] of Object.entries(defaultValues(defaults))) session.print(`${key}=${value}`);
    return;
  }
  if (operands.length !== 1) usage(E_USAGE);
  const name = operands[0];
  if (name.length > NAME_MAX_LENGTH || !isValidName(name, flags.has(BAD_NAMES))) session.fail(E_BAD_ARG, `invalid user name '${name}'`);
  const home = request.home ?? `${defaults.home}/${name}`;
  const system = flags.has('r');
  const makesHome = !flags.has('M') && (flags.has('m') || (!system && session.flag('CREATE_HOME')));
  const expire = request.expire ?? session.dayNumber(defaults.expire) ?? -1;
  const ownGroup = flags.has('U');

  session.onFailure(() => session.log(`failed adding user '${name}', data deleted`));
  if (session.passwd.locate(name) !== undefined) session.fail(E_NAME_IN_USE, `user '${name}' already exists`);
  if (ownGroup && session.group.locate(name) !== undefined) {
    session.fail(E_NAME_IN_USE, `group ${name} exists - if you want to add this user to that group, use -g.`);
  }
  session.open('passwd', E_PW_UPDATE);
  session.open('group', E_GRP_UPDATE);
  const shadowGroups = session.present('gshadow');
  if (shadowGroups) session.open('gshadow', E_GRP_UPDATE);
  const shadowed = session.present('shadow');
  if (request.uid !== null && !flags.has('o') && session.passwd.records.some((record) => record.uid === request.uid)) {
    session.fail(E_UID_IN_USE, `UID ${request.uid} is not unique`);
  }
  const uid = request.uid ?? session.newUid(system);
  if (uid === null) session.fail(E_UID_IN_USE, "can't create user");
  if (shadowed) session.open('shadow', E_PW_UPDATE);

  let gid = request.gid ?? defaults.group;
  if (ownGroup) {
    const own = session.newGid(system, uid);
    if (own === null) session.fail(E_UID_IN_USE, "can't create group");
    gid = own;
    session.group.append({ name, passwd: SHADOW_PASSWD_STRING, gid, members: [] });
    if (shadowGroups) session.gshadow.append({ name, passwd: '!', admins: [], members: [] });
    session.log(`new group: name=${name}, GID=${gid}`);
    session.announce({
      topic: 'linux.iam.group.created', payload: { deviceId: session.host.deviceId, groupName: name, gid, systemGroup: system, userPrivateGroup: true },
    });
  }

  const uidMin = session.number('UID_MIN', 1000);
  const uidMax = session.number('UID_MAX', 60000);
  const delegates = !system && (request.uid === null || request.uid === 0 || (uid >= uidMin && uid <= uidMax));
  for (const [kind, what, status, noun] of [['subuid', 'UID', E_SUB_UID_UPDATE, 'user'], ['subgid', 'GID', E_SUB_GID_UPDATE, 'group']] as const) {
    if (!delegates || !session.present(kind)) continue;
    session.open(kind, status);
    const range = newSubordinateRange(session, what);
    if (range === null) session.fail(status, `can't create subordinate ${noun} IDs`);
    addRange(session[kind], name, range.start, range.count);
  }

  const shell = request.shell ?? defaults.shell;
  session.log(`new user: name=${name}, UID=${uid}, GID=${gid}, home=${home}, shell=${shell}, from=${session.host.caller().tty ?? 'none'}`);
  session.passwd.append({ name, passwd: shadowed ? SHADOW_PASSWD_STRING : request.password, uid, gid, gecos: request.comment, dir: home, shell });
  if (shadowed) {
    session.shadow.append({
      name, passwd: request.password, lastChange: session.today() || -1, flag: '',
      ...(system
        ? { min: -1, max: -1, warn: -1, inactive: -1, expire: -1 }
        : {
          min: session.number('PASS_MIN_DAYS', -1), max: session.number('PASS_MAX_DAYS', -1), warn: session.number('PASS_WARN_AGE', -1),
          inactive: defaults.inactive, expire,
        }),
    });
  }
  for (const group of session.group.records.filter((record) => request.groups.includes(record.name))) {
    session.group.update({ ...group, members: withMember(group.members, name) });
    session.log(`add '${name}' to group '${group.name}'`);
    session.announce({
      topic: 'linux.iam.group.membership-changed', payload: { deviceId: session.host.deviceId, groupName: group.name, gid: group.gid, username: name, action: 'added' },
    });
  }
  if (shadowGroups) {
    for (const group of session.gshadow.records.filter((record) => request.groups.includes(record.name))) {
      session.gshadow.update({ ...group, members: withMember(group.members, name) });
      session.log(`add '${name}' to shadow group '${group.name}'`);
    }
  }
  if (!flags.has('l') && !session.isRelocated && !session.passwd.records.some((other) => other.uid === uid && other.name !== name)) session.host.resetLastLogin(uid);
  const homeCreated = makesHome && createHome(session, home, uid, gid, defaults.skel);
  if (!system && defaults.mailSpool.toLowerCase() === 'yes') createMail(session, name, uid, gid);
  session.announce({
    topic: 'linux.iam.user.created',
    payload: {
      deviceId: session.host.deviceId, username: name, uid, gid, home, shell, kind: system ? 'system' : 'regular',
      supplementaryGroups: request.groups, userPrivateGroupCreated: ownGroup, homeCreated,
    },
  });
  session.commit();
}

export function runUseradd(host: ShadowToolHost, args: readonly string[]): ShadowToolResult {
  return runTool(PROGRAM, host, (session) => main(session, args));
}
