import { IAM_PATHS } from '../iam/fs/IamPaths';
import { withoutMember, type PasswdRecord } from './AccountRecords';
import { AccountSession, E_USAGE, longOptions, runTool, type ShadowToolHost, type ShadowToolResult } from './AccountSession';
import { removeRange } from './SubordinateIds';

const PROGRAM = 'userdel';
const E_PW_UPDATE = 1;
const E_BAD_ARG = 3;
const E_NOTFOUND = 6;
const E_USER_BUSY = 8;
const E_GRP_UPDATE = 10;
const E_HOMEDIR = 12;
const E_SUB_UID_UPDATE = 16;
const E_SUB_GID_UPDATE = 18;
const EXTRAUSERS = '\u0003';

export const USERDEL_USAGE = `${[
  `Usage: ${PROGRAM} [options] LOGIN`, '', 'Options:',
  '  -f, --force                   force removal of files,',
  '                                even if not owned by user',
  '  -h, --help                    display this help message and exit',
  '  -r, --remove                  remove home directory and mail spool',
  '  -R, --root CHROOT_DIR         directory to chroot into',
  '  -P, --prefix PREFIX_DIR       prefix directory where are located the /etc/* files',
  '      --extrausers              Use the extra users database',
  '  -Z, --selinux-user            remove any SELinux user mapping for the user', '',
].join('\n')}\n`;

const LONG = longOptions([
  ['force', 'f', false], ['help', 'h', false], ['remove', 'r', false], ['root', 'R', true], ['prefix', 'P', true], ['selinux-user', 'Z', false],
  ['extrausers', EXTRAUSERS, false],
]);

function removeUserGroup(session: AccountSession, user: PasswdRecord, force: boolean): boolean {
  const { name } = user;
  const group = session.group.locate(name);
  if (group === undefined) return false;
  if (group.gid !== user.gid) {
    session.complain(`group ${name} not removed because it is not the primary group of user ${name}.`);
    return false;
  }
  if (group.members.length > 0) {
    session.complain(`group ${name} not removed because it has other members.`);
    return false;
  }
  if (!force && session.passwd.records.some((other) => other.name !== name && other.gid === group.gid)) {
    session.complain(`group ${name} is the primary group of another user and is not removed.`);
    return false;
  }
  session.group.remove(group);
  session.log(`removed group '${name}' owned by '${name}'`);
  const shadow = session.present('gshadow') ? session.gshadow.locate(name) : undefined;
  if (shadow !== undefined) {
    session.gshadow.remove(shadow);
    session.log(`removed shadow group '${name}' owned by '${name}'`);
  }
  session.announce({ topic: 'linux.iam.group.deleted', payload: { deviceId: session.host.deviceId, groupName: name, gid: group.gid, userPrivateGroup: true } });
  return true;
}

function leaveGroups(session: AccountSession, name: string): string[] {
  const left: string[] = [];
  for (const group of session.group.records.filter((record) => record.members.includes(name))) {
    session.group.update({ ...group, members: withoutMember(group.members, name) });
    session.log(`delete '${name}' from group '${group.name}'`);
    left.push(group.name);
  }
  return left;
}

function leaveShadowGroups(session: AccountSession, name: string): void {
  if (!session.present('gshadow')) return;
  for (const group of session.gshadow.records.filter((record) => record.members.includes(name) || record.admins.includes(name))) {
    session.gshadow.update({ ...group, members: withoutMember(group.members, name), admins: withoutMember(group.admins, name) });
    session.log(`delete '${name}' from shadow group '${group.name}'`);
  }
}

function removeMailbox(session: AccountSession, user: PasswdRecord, force: boolean): number {
  const { vfs } = session.host;
  const mailbox = session.real(`${session.setting('MAIL_DIR') ?? IAM_PATHS.mailSpoolDir}/${user.name}`);
  const inode = vfs.lstat(mailbox);
  if (inode === null) {
    session.complain(`${user.name} mail spool (${mailbox}) not found`);
    return 0;
  }
  if (!force && inode.uid !== user.uid) {
    session.complain(`${mailbox} not owned by ${user.name}, not removing`);
    return 1;
  }
  if (vfs.deleteFile(mailbox)) return 0;
  session.complain(`warning: can't remove ${mailbox}: Operation not permitted`);
  return 1;
}

function removeHome(session: AccountSession, user: PasswdRecord, force: boolean): { errors: number; removed: boolean } {
  const { vfs } = session.host;
  const home = session.real(user.dir);
  const inode = vfs.resolveInode(home);
  if (inode === null) {
    session.complain(`${user.name} home directory (${home}) not found`);
    return { errors: 0, removed: false };
  }
  if (!force && inode.uid !== user.uid) {
    session.complain(`${home} not owned by ${user.name}, not removing`);
    return { errors: 1, removed: false };
  }
  vfs.rmrf(home);
  if (!vfs.exists(home)) return { errors: 0, removed: true };
  session.complain(`error removing directory ${home}`);
  return { errors: 1, removed: false };
}

function main(session: AccountSession, args: readonly string[]): void {
  const usage = (status: number): never => session.usage(status, USERDEL_USAGE);
  const { seen, operands } = session.options(args, 'fhrR:P:Z', LONG, usage);
  session.applyRoots(seen);
  for (const { letter } of seen) {
    if (letter === 'h') usage(0);
    if (letter === EXTRAUSERS) session.useExtraUsers();
    if (letter === 'Z') session.fail(E_BAD_ARG, session.isPrefixed ? '-Z cannot be used with --prefix' : '-Z requires SELinux enabled kernel');
  }
  session.settleOptions();
  if (operands.length !== 1) usage(E_USAGE);
  const has = (letter: string): boolean => seen.some((option) => option.letter === letter);
  const force = has('f');
  const [name] = operands;
  const user = session.passwd.locate(name);
  if (user === undefined) session.fail(E_NOTFOUND, `user '${name}' does not exist`);
  if (!session.isRelocated) {
    const busy = session.host.processOf(user.uid);
    if (busy !== null) {
      session.complain(`user ${name} is currently used by process ${busy}`);
      if (!force) session.fail(E_USER_BUSY);
    }
  }
  session.open('passwd', E_PW_UPDATE);
  if (session.present('shadow')) session.open('shadow', E_PW_UPDATE);
  session.open('group', E_GRP_UPDATE);
  if (session.present('gshadow')) session.open('gshadow', E_GRP_UPDATE);
  if (session.present('subuid')) session.open('subuid', E_SUB_UID_UPDATE);
  if (session.present('subgid')) session.open('subgid', E_SUB_GID_UPDATE);

  session.passwd.remove(user);
  const shadow = session.present('shadow') ? session.shadow.locate(name) : undefined;
  if (shadow !== undefined) session.shadow.remove(shadow);
  for (const kind of ['subuid', 'subgid'] as const) {
    if (session.present(kind)) removeRange(session[kind], name, 0, Number.MAX_SAFE_INTEGER);
  }
  session.log(`delete user '${name}'`);
  const memberOf = leaveGroups(session, name);
  const privateGroupRemoved = session.flag('USERGROUPS_ENAB') && removeUserGroup(session, user, force);
  leaveShadowGroups(session, name);

  let errors = 0;
  let homeRemoved = false;
  if (has('r')) {
    errors += removeMailbox(session, user, force);
    const home = removeHome(session, user, force);
    errors += home.errors;
    homeRemoved = home.removed;
  }
  const command = session.setting('USERDEL_CMD');
  if (command !== null && !session.isPrefixed) session.host.runCommand(command, [name]);
  session.announce({
    topic: 'linux.iam.user.deleted',
    payload: { deviceId: session.host.deviceId, username: name, uid: user.uid, homeRemoved, privateGroupRemoved, memberOf },
  });
  session.commit();
  if (errors > 0) session.fail(E_HOMEDIR);
}

export function runUserdel(host: ShadowToolHost, args: readonly string[]): ShadowToolResult {
  return runTool(PROGRAM, host, (session) => main(session, args));
}
