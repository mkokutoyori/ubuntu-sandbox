import { strtolWhole } from '@/network/core/CRuntime';
import { IAM_PATHS } from '../iam/fs/IamPaths';
import { isValidName, NAME_MAX_LENGTH, SHADOW_PASSWD_STRING, withMember, withoutMember, type PasswdRecord, type ShadowRecord } from './AccountRecords';
import {
  AccountSession, dateText, E_BAD_ARG, E_USAGE, identifier, longOptions, runTool, validField, type OptionSeen, type ShadowToolHost, type ShadowToolResult,
} from './AccountSession';
import { chownTree } from './AccountTrees';
import { addRange, rangeOf, removeRange } from './SubordinateIds';

const PROGRAM = 'usermod';
const E_PW_UPDATE = 1;
const E_UID_IN_USE = 4;
const E_NOTFOUND = 6;
const E_USER_BUSY = 8;
const E_NAME_IN_USE = 9;
const E_GRP_UPDATE = 10;
const E_HOMEDIR = 12;
const E_SUB_UID_UPDATE = 16;
const E_SUB_GID_UPDATE = 18;
const BAD_NAMES = 'b';

export const USERMOD_USAGE = `${[
  `Usage: ${PROGRAM} [options] LOGIN`, '', 'Options:',
  '  -b, --badnames                allow bad names',
  '  -c, --comment COMMENT         new value of the GECOS field',
  '  -d, --home HOME_DIR           new home directory for the user account',
  '  -e, --expiredate EXPIRE_DATE  set account expiration date to EXPIRE_DATE',
  '  -f, --inactive INACTIVE       set password inactive after expiration',
  '                                to INACTIVE',
  '  -g, --gid GROUP               force use GROUP as new primary group',
  '  -G, --groups GROUPS           new list of supplementary GROUPS',
  '  -a, --append                  append the user to the supplemental GROUPS',
  '                                mentioned by the -G option without removing',
  '                                the user from other groups',
  '  -h, --help                    display this help message and exit',
  '  -l, --login NEW_LOGIN         new value of the login name',
  '  -L, --lock                    lock the user account',
  '  -m, --move-home               move contents of the home directory to the',
  '                                new location (use only with -d)',
  '  -o, --non-unique              allow using duplicate (non-unique) UID',
  '  -p, --password PASSWORD       use encrypted password for the new password',
  '  -R, --root CHROOT_DIR         directory to chroot into',
  '  -P, --prefix PREFIX_DIR       prefix directory where are located the /etc/* files',
  '  -s, --shell SHELL             new login shell for the user account',
  '  -u, --uid UID                 new UID for the user account',
  '  -U, --unlock                  unlock the user account',
  '  -v, --add-subuids FIRST-LAST  add range of subordinate uids',
  '  -V, --del-subuids FIRST-LAST  remove range of subordinate uids',
  '  -w, --add-subgids FIRST-LAST  add range of subordinate gids',
  '  -W, --del-subgids FIRST-LAST  remove range of subordinate gids',
  '  -Z, --selinux-user SEUSER     new SELinux user mapping for the user account', '',
].join('\n')}\n`;

const LONG = longOptions([
  ['append', 'a', false], ['badnames', BAD_NAMES, false], ['comment', 'c', true], ['home', 'd', true], ['expiredate', 'e', true], ['inactive', 'f', true],
  ['gid', 'g', true], ['groups', 'G', true], ['help', 'h', false], ['login', 'l', true], ['lock', 'L', false], ['move-home', 'm', false],
  ['non-unique', 'o', false], ['password', 'p', true], ['root', 'R', true], ['prefix', 'P', true], ['shell', 's', true], ['uid', 'u', true],
  ['unlock', 'U', false], ['add-subuids', 'v', true], ['del-subuids', 'V', true], ['add-subgids', 'w', true], ['del-subgids', 'W', true],
  ['selinux-user', 'Z', true],
]);

type Range = { first: number; last: number };

interface Request {
  flags: Set<string>;
  comment?: string;
  home?: string;
  expire?: number;
  inactive?: number;
  gid?: number;
  groups: string[];
  login?: string;
  password?: string;
  shell?: string;
  uid?: number;
  ranges: Record<'v' | 'V' | 'w' | 'W', Range[]>;
}

function readOptions(session: AccountSession, seen: readonly OptionSeen[], usage: (status: number) => never): Request {
  const request: Request = { flags: new Set(), groups: [], ranges: { v: [], V: [], w: [], W: [] } };
  const field = (value: string): string => (validField(value) ? value : session.fail(E_BAD_ARG, `invalid field '${value}'`));
  for (const { letter, argument } of seen) {
    switch (letter) {
      case 'c': request.comment = field(argument);
        break;
      case 'd': request.home = field(argument);
        break;
      case 'e': {
        const day = session.dayNumber(argument);
        if (day === null || day < -1) session.fail(E_BAD_ARG, `invalid date '${argument}'`);
        request.expire = day;
        break;
      }
      case 'f': {
        const days = strtolWhole(argument, 0);
        if (days === null || days < -1) session.fail(E_BAD_ARG, `invalid numeric argument '${argument}'`);
        request.inactive = days;
        break;
      }
      case 'g': {
        const group = session.groupByNameOrId(argument);
        if (group === undefined) session.fail(E_NOTFOUND, `group '${argument}' does not exist`);
        request.gid = group.gid;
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
      case 'l':
        if (argument.length > NAME_MAX_LENGTH || !isValidName(argument, request.flags.has(BAD_NAMES))) session.fail(E_BAD_ARG, `invalid user name '${argument}'`);
        request.login = argument;
        break;
      case 'p': request.password = argument;
        break;
      case 's': request.shell = field(argument);
        break;
      case 'u': {
        const uid = identifier(argument);
        if (uid === null) session.fail(E_BAD_ARG, `invalid user ID '${argument}'`);
        request.uid = uid;
        break;
      }
      case 'v': case 'V': case 'w': case 'W': {
        const range = rangeOf(argument);
        if (range === null) session.fail(E_BAD_ARG, `invalid subordinate ${letter.toLowerCase() === 'v' ? 'uid' : 'gid'} range '${argument}'`);
        request.ranges[letter].unshift(range);
        break;
      }
      case 'Z': session.fail(E_BAD_ARG, session.isPrefixed ? '-Z cannot be used with --prefix' : '-Z requires SELinux enabled kernel');
        break;
      default:
    }
    request.flags.add(letter);
  }
  session.settleOptions();
  return request;
}

function refuseConflicts(session: AccountSession, flags: ReadonlySet<string>, usage: (status: number) => never): void {
  const refuse = (text: string): never => { session.complain(text); return usage(E_USAGE); };
  if (flags.size === 0) refuse('no options');
  if (flags.has('a') && !flags.has('G')) refuse('-a flag is only allowed with the -G flag');
  if ([flags.has('L'), flags.has('p'), flags.has('U')].filter(Boolean).length > 1) refuse('the -L, -p, and -U flags are exclusive');
  if (flags.has('o') && !flags.has('u')) refuse('-o flag is only allowed with the -u flag');
  if (flags.has('m') && !flags.has('d')) refuse('-m flag is only allowed with the -d flag');
}

function newPassword(session: AccountSession, request: Request, login: string, current: string): string {
  if (request.flags.has('L') && !current.startsWith('!')) {
    session.log(`lock user '${login}' password`);
    return `!${current}`;
  }
  if (request.flags.has('U') && current.startsWith('!')) {
    if (current === '!') {
      session.complain("unlocking the user's password would result in a passwordless account.\nYou should set a password with usermod -p to unlock this user's password.");
      return current;
    }
    session.log(`unlock user '${login}' password`);
    return current.slice(1);
  }
  if (request.password !== undefined) {
    session.log(`change user '${login}' password`);
    return request.password;
  }
  return current;
}

function updateAccount(session: AccountSession, user: PasswdRecord, shadow: ShadowRecord | undefined, request: Request, login: string): void {
  const { flags } = request;
  const next: PasswdRecord = { ...user, name: login };
  if (login !== user.name) session.log(`change user name '${user.name}' to '${login}'`);
  if (user.passwd !== SHADOW_PASSWD_STRING || !session.present('shadow')) next.passwd = newPassword(session, request, login, user.passwd);
  if (request.uid !== undefined) {
    session.log(`change user '${login}' UID from '${user.uid}' to '${request.uid}'`);
    next.uid = request.uid;
  }
  if (request.gid !== undefined) {
    session.log(`change user '${login}' GID from '${user.gid}' to '${request.gid}'`);
    next.gid = request.gid;
  }
  if (request.comment !== undefined) next.gecos = request.comment;
  if (request.home !== undefined) {
    session.log(`change user '${login}' home from '${user.dir}' to '${request.home}'`);
    next.dir = request.home;
  }
  if (request.shell !== undefined) {
    session.log(`change user '${login}' shell from '${user.shell}' to '${request.shell}'`);
    next.shell = request.shell;
  }
  if (session.present('shadow')) {
    const forced = (request.password !== undefined && next.passwd === SHADOW_PASSWD_STRING) || request.expire !== undefined || request.inactive !== undefined;
    let entry = shadow;
    if (entry === undefined && forced) {
      entry = {
        name: login, passwd: next.passwd, lastChange: session.today() || -1, min: session.number('PASS_MIN_DAYS', -1), max: session.number('PASS_MAX_DAYS', -1),
        warn: session.number('PASS_WARN_AGE', -1), inactive: -1, expire: -1, flag: '',
      };
      next.passwd = SHADOW_PASSWD_STRING;
    }
    if (entry !== undefined) {
      const changed: ShadowRecord = { ...entry, name: login };
      if (request.inactive !== undefined) {
        session.log(`change user '${login}' inactive from '${entry.inactive}' to '${request.inactive}'`);
        changed.inactive = request.inactive;
      }
      if (request.expire !== undefined) {
        session.log(`change user '${login}' expiration from '${dateText(entry.expire)}' to '${dateText(request.expire)}'`);
        changed.expire = request.expire;
      }
      changed.passwd = newPassword(session, request, login, entry.passwd);
      if (request.password !== undefined) changed.lastChange = session.today() || -1;
      if (login !== user.name || request.expire !== undefined || request.inactive !== undefined || ['p', 'L', 'U'].some((letter) => flags.has(letter))) {
        session.shadow.update(changed, user.name);
      }
    }
  }
  session.passwd.update(next, user.name);
}

function updateGroups(session: AccountSession, name: string, request: Request, login: string): void {
  const { flags, groups } = request;
  const { deviceId } = session.host;
  const chooses = flags.has('G');
  const staysIn = (group: string, wasMember: boolean): boolean => chooses && ((wasMember && flags.has('a')) || groups.includes(group));
  const revised = (group: string, members: string[], shadow: string): string[] | null => {
    const was = members.includes(name);
    const is = staysIn(group, was);
    if (!was && !is) return null;
    if (!was) {
      session.log(`add '${login}' to ${shadow}group '${group}'`);
      return withMember(members, login);
    }
    if (chooses && !is) {
      session.log(`delete '${name}' from ${shadow}group '${group}'`);
      return withoutMember(members, name);
    }
    if (login === name) return null;
    session.log(`change '${name}' to '${login}' in ${shadow}group '${group}'`);
    return withMember(withoutMember(members, name), login);
  };
  for (const group of session.group.records) {
    const members = revised(group.name, group.members, '');
    if (members === null) continue;
    session.group.update({ ...group, members });
    if (login !== name && members.includes(login) && group.members.includes(name)) continue;
    session.announce({
      topic: 'linux.iam.group.membership-changed',
      payload: { deviceId, groupName: group.name, gid: group.gid, username: login, action: members.includes(login) ? 'added' : 'removed' },
    });
  }
  if (!session.present('gshadow')) return;
  for (const group of session.gshadow.records) {
    const renamedAdmin = login !== name && group.admins.includes(name);
    if (renamedAdmin) session.log(`change admin '${name}' to '${login}' in shadow group '${group.name}'`);
    const members = revised(group.name, group.members, 'shadow ');
    if (members === null && !renamedAdmin) continue;
    session.gshadow.update({
      ...group, members: members ?? group.members, admins: renamedAdmin ? withMember(withoutMember(group.admins, name), login) : group.admins,
    });
  }
}

function moveHome(session: AccountSession, user: PasswdRecord, request: Request): void {
  const { vfs } = session.host;
  const from = session.real(user.dir);
  const to = session.real(request.home as string);
  if (vfs.exists(to)) session.fail(E_HOMEDIR, `directory ${request.home} exists`);
  const inode = vfs.resolveInode(from);
  if (inode === null) return;
  if (inode.type !== 'directory') {
    session.fail(E_HOMEDIR, `The previous home directory (${user.dir}) was not a directory. It is not removed and no home directories are created.`);
  }
  if (!vfs.rename(from, to)) session.fail(E_HOMEDIR, `cannot rename directory ${from} to ${to}`);
  chownTree(vfs, to, { uid: user.uid, gid: user.gid }, { uid: request.uid ?? null, gid: request.gid ?? null });
}

function moveMailbox(session: AccountSession, user: PasswdRecord, request: Request, login: string): void {
  const { vfs } = session.host;
  const directory = session.setting('MAIL_DIR') ?? IAM_PATHS.mailSpoolDir;
  const mailbox = session.real(`${directory}/${user.name}`);
  const inode = vfs.resolveInode(mailbox);
  if (inode === null) return;
  if (inode.uid !== user.uid) {
    session.complain(`warning: ${mailbox} not owned by ${user.name}`);
    return;
  }
  if (request.uid !== undefined) vfs.chown(mailbox, request.uid, inode.gid);
  if (login !== user.name) vfs.rename(mailbox, session.real(`${directory}/${login}`));
}

function main(session: AccountSession, args: readonly string[]): void {
  const usage = (status: number): never => session.usage(status, USERMOD_USAGE);
  const { seen, operands } = session.options(args, 'abc:d:e:f:g:G:hl:Lmop:R:s:u:UP:v:w:V:W:Z:', LONG, usage);
  session.applyRoots(seen);
  const request = readOptions(session, seen, usage);
  const { flags } = request;
  if (operands.length !== 1) usage(E_USAGE);
  const [name] = operands;
  const user = session.passwd.locate(name);
  if (user === undefined) session.fail(E_NOTFOUND, `user '${name}' does not exist`);
  const shadow = session.present('shadow') ? session.shadow.locate(name) : undefined;
  refuseConflicts(session, flags, usage);

  if (request.uid === user.uid) delete request.uid;
  if (request.gid === user.gid) delete request.gid;
  if (request.shell === user.shell) delete request.shell;
  if (request.login === name) delete request.login;
  if (request.inactive === (shadow?.inactive ?? 0)) delete request.inactive;
  if (request.expire === (shadow?.expire ?? 0)) delete request.expire;
  if (request.home === user.dir) delete request.home;
  if (request.comment === user.gecos) delete request.comment;
  const touchesAccount = [request.uid, request.gid, request.shell, request.login, request.inactive, request.expire, request.home, request.comment, request.password]
    .some((value) => value !== undefined) || flags.has('L') || flags.has('U');
  const delegates = ['v', 'V', 'w', 'W'].some((letter) => flags.has(letter));
  if (!touchesAccount && !flags.has('G') && !delegates) {
    session.print(`${PROGRAM}: no changes`);
    return;
  }
  if (!session.present('shadow') && (request.expire !== undefined || request.inactive !== undefined)) session.fail(E_USAGE, 'shadow passwords required for -e and -f');
  const login = request.login ?? name;
  if (request.login !== undefined && session.passwd.locate(login) !== undefined) session.fail(E_NAME_IN_USE, `user '${login}' already exists`);
  if (request.uid !== undefined && !flags.has('o') && session.passwd.records.some((record) => record.uid === request.uid)) {
    session.fail(E_UID_IN_USE, `UID '${request.uid}' already exists`);
  }
  for (const [kind, add, remove] of [['subuid', 'v', 'V'], ['subgid', 'w', 'W']] as const) {
    if ((flags.has(add) || flags.has(remove)) && !session.present(kind)) {
      session.fail(E_USAGE, `${session.shown(IAM_PATHS[kind])} does not exist, you cannot use the flags -${add} or -${remove}`);
    }
  }
  if (!session.isRelocated && (request.uid !== undefined || request.login !== undefined || request.home !== undefined || flags.has('V') || flags.has('W'))) {
    const busy = session.host.processOf(user.uid);
    if (busy !== null) session.fail(E_USER_BUSY, `user ${name} is currently used by process ${busy}`);
  }

  session.open('passwd', E_PW_UPDATE);
  if (session.present('shadow')) session.open('shadow', E_PW_UPDATE);
  const touchesGroups = flags.has('G') || request.login !== undefined;
  if (touchesGroups) {
    session.open('group', E_GRP_UPDATE);
    if (session.present('gshadow')) session.open('gshadow', E_GRP_UPDATE);
  }
  if (flags.has('v') || flags.has('V')) session.open('subuid', E_SUB_UID_UPDATE);
  if (flags.has('w') || flags.has('W')) session.open('subgid', E_SUB_GID_UPDATE);
  if (touchesAccount) updateAccount(session, user, shadow, request, login);
  if (touchesGroups) updateGroups(session, name, request, login);
  for (const [kind, add, remove] of [['subuid', 'v', 'V'], ['subgid', 'w', 'W']] as const) {
    for (const { first, last } of request.ranges[remove]) removeRange(session[kind], name, first, last - first + 1);
    for (const { first, last } of request.ranges[add]) addRange(session[kind], name, first, last - first + 1);
  }
  const { deviceId } = session.host;
  const uid = request.uid ?? user.uid;
  if (flags.has('L') || flags.has('U')) {
    session.announce({ topic: 'linux.iam.user.lock-state-changed', payload: { deviceId, username: login, uid, locked: flags.has('L') } });
  }
  if (request.password !== undefined) session.announce({ topic: 'linux.iam.user.password-changed', payload: { deviceId, username: login, uid, disabled: false } });
  const changedFields = Object.entries({
    login: request.login, uid: request.uid, gid: request.gid, gecos: request.comment, home: request.home, shell: request.shell, inactive: request.inactive, expire: request.expire,
  }).filter(([, value]) => value !== undefined).map(([field]) => field);
  if (changedFields.length > 0) session.announce({ topic: 'linux.iam.user.modified', payload: { deviceId, username: login, uid, changedFields } });
  session.commit();
  if (flags.has('m') && request.home !== undefined) moveHome(session, user, request);
  if (request.login !== undefined || request.uid !== undefined) moveMailbox(session, user, request, login);
  if (request.uid !== undefined) session.host.moveLastLogin(user.uid, request.uid);
  if (request.uid === undefined && request.gid === undefined) return;
  if (!flags.has('m')) {
    const home = session.real(request.home ?? user.dir);
    const inode = session.host.vfs.resolveInode(home);
    if (inode !== null && (inode.uid === user.uid || inode.uid === request.uid)) {
      chownTree(session.host.vfs, home, { uid: user.uid, gid: user.gid }, { uid: request.uid ?? null, gid: request.gid ?? null });
    }
  }
}

export function runUsermod(host: ShadowToolHost, args: readonly string[]): ShadowToolResult {
  return runTool(PROGRAM, host, (session) => main(session, args));
}
