import { strtolWhole } from '@/network/core/CRuntime';
import { batchPasswordRequest, batchPasswordUsage, shaRounds } from '../iam/BatchPasswordOptions';
import { isValidName, NAME_MAX_LENGTH, SHADOW_PASSWD_STRING, type PasswdRecord } from './AccountRecords';
import { AccountSession, identifier, longOptions, runTool, type ShadowToolHost, type ShadowToolResult } from './AccountSession';
import { agingDefaults } from './ShadowConversion';
import { newSubordinateRange } from './SubordinateIds';

const EXIT_FAILURE = 1;

export const CHGPASSWD_USAGE = batchPasswordUsage('chgpasswd');

export const NEWUSERS_USAGE = `${[
  'Usage: newusers [options]', '', 'Options:',
  '  -b, --badnames                allow bad names',
  '  -h, --help                    display this help message and exit',
  '  -r, --system                  create system accounts',
  '  -R, --root CHROOT_DIR         directory to chroot into', '',
].join('\n')}\n`;

const NEWUSERS_LONG = longOptions([['badnames', 'b', false], ['help', 'h', false], ['system', 'r', false], ['root', 'R', true]]);

function chgpasswd(session: AccountSession, args: readonly string[], input: string): void {
  const request = batchPasswordRequest(session.program, (path) => session.host.vfs.exists(path), args);
  if ('exitCode' in request) session.end(request);
  if (request.root !== '') session.chroot(request.root);
  session.open('group', EXIT_FAILURE);
  const shadowed = session.present('gshadow');
  if (shadowed) session.open('gshadow', EXIT_FAILURE);
  const lines = input.split('\n');
  const unfinished = lines.pop() ?? '';
  let errors = 0;
  const refuse = (line: number, text: string): void => { session.complain(`line ${line}: ${text}`); errors += 1; };
  lines.forEach((text, index) => {
    const colon = text.indexOf(':');
    if (colon < 0) return refuse(index + 1, 'missing new password');
    const name = text.slice(0, colon);
    const password = text.slice(colon + 1);
    const group = session.group.locate(name);
    if (group === undefined) return refuse(index + 1, `group '${name}' does not exist`);
    const secret = request.method === null && !request.throughPam ? password : session.encrypt(password, request.method, shaRounds(request.rounds));
    const known = shadowed ? session.gshadow.locate(name) : undefined;
    const hides = group.passwd === SHADOW_PASSWD_STRING;
    if (known !== undefined || (shadowed && hides)) {
      session.gshadow.update({ ...(known ?? { name, admins: [], members: [...group.members] }), passwd: secret });
      if (hides) return undefined;
    }
    return session.group.update({ ...group, passwd: secret });
  });
  if (unfinished !== '') refuse(lines.length + 1, 'line too long');
  if (errors > 0) session.fail(EXIT_FAILURE, 'error detected, changes ignored');
  session.commit();
}

function userIdFor(session: AccountSession, text: string, system: boolean): number | null {
  if (/^\d/.test(text)) {
    const uid = identifier(text);
    if (uid === null) session.complain(`invalid user ID '${text}'`);
    return uid;
  }
  if (text === '') return session.newUid(system);
  const known = session.passwd.locate(text);
  if (known === undefined) session.complain(`user '${text}' does not exist`);
  return known?.uid ?? null;
}

function groupFor(session: AccountSession, user: string, text: string, uid: number, system: boolean): number | null {
  const known = session.group.locate(text);
  if (known !== undefined) return known.gid;
  const numeric = /^\d/.test(text);
  const wanted = numeric ? strtolWhole(text) : session.newGid(system, uid);
  if (numeric && (wanted === null || identifier(text) === null)) {
    session.complain(`invalid group ID '${text}'`);
    return null;
  }
  if (wanted === null) return null;
  if (numeric && session.group.records.some(({ gid }) => gid === wanted)) return wanted;
  const name = text !== '' && !numeric ? text : user;
  if (name.length > NAME_MAX_LENGTH || !isValidName(name, false)) {
    session.complain(`invalid group name '${name}'`);
    return null;
  }
  const shadowed = session.present('gshadow');
  if (shadowed && session.gshadow.locate(name) !== undefined) {
    session.complain(`group '${name}' is a shadow group, but does not exist in /etc/group`);
    return null;
  }
  if (shadowed) session.gshadow.update({ name, passwd: '*', admins: [], members: [] });
  session.group.update({ name, passwd: shadowed ? SHADOW_PASSWD_STRING : '*', gid: wanted, members: [] });
  session.announce({
    topic: 'linux.iam.group.created',
    payload: { deviceId: session.host.deviceId, groupName: name, gid: wanted, systemGroup: system, userPrivateGroup: name === user },
  });
  return wanted;
}

function makeHome(session: AccountSession, { dir, uid, gid }: PasswdRecord, line: number): void {
  const { vfs } = session.host;
  const path = session.real(dir);
  if (vfs.exists(path)) return;
  const parent = vfs.resolveInode(path.replace(/\/[^/]+\/*$/, '') || '/');
  if (parent?.type !== 'directory') {
    session.complain(`line ${line}: mkdir ${dir} failed: ${parent === null ? 'No such file or directory' : 'Not a directory'}`);
    return;
  }
  vfs.mkdir(path, session.number('HOME_MODE', 0o777 & ~session.number('UMASK', 0o022)), uid, gid);
}

interface NewPassword { readonly line: number; readonly name: string; readonly password: string }

function newusers(session: AccountSession, args: readonly string[], input: string): void {
  const usage = (status: number): never => session.usage(status, NEWUSERS_USAGE);
  const { seen, operands } = session.options(args, 'bhr', NEWUSERS_LONG, usage, EXIT_FAILURE);
  session.applyRoots(seen);
  const flags = new Set(seen.map(({ letter }) => letter));
  if (flags.has('h')) usage(0);
  session.settleOptions();
  if (operands.length > 1) usage(EXIT_FAILURE);
  let text = input;
  if (operands.length === 1) {
    const path = session.host.vfs.normalizePath(operands[0], session.host.workingDirectory());
    const inode = session.host.vfs.resolveInode(path);
    if (inode === null) session.fail(EXIT_FAILURE, `${args[0]}: No such file or directory`);
    text = session.host.vfs.readFile(path) ?? '';
  }
  const system = flags.has('r');
  const shadowed = session.present('shadow');
  for (const kind of ['passwd', 'shadow', 'group', 'gshadow'] as const) if (kind === 'passwd' || kind === 'group' || session.present(kind)) session.open(kind, EXIT_FAILURE);
  const ranges = ([['subuid', 'UID', 'user'], ['subgid', 'GID', 'group']] as const).filter(([kind]) => !system && session.present(kind));
  for (const [kind] of ranges) session.open(kind, EXIT_FAILURE);
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  const passwords: NewPassword[] = [];
  let errors = 0;
  lines.forEach((entry, index) => {
    const line = index + 1;
    const refuse = (reason: string): void => { session.complain(`line ${line}: ${reason}`); errors += 1; };
    const fields = entry.split(':');
    if (fields.length !== 7) return refuse('invalid line');
    const [name, password, uidText, gidText, gecos, dir, shell] = fields;
    if (session.passwd.locate(name) === undefined) {
      const uid = userIdFor(session, uidText, system);
      if (uid === null) return refuse("can't create user");
      const gid = groupFor(session, name, gidText, uid, system);
      if (gid === null) return refuse("can't create group");
      if (name.length > NAME_MAX_LENGTH || !isValidName(name, flags.has('b'))) {
        session.complain(`invalid user name '${name}'`);
        return refuse("can't create user");
      }
      session.passwd.update({ name, passwd: SHADOW_PASSWD_STRING, uid, gid, gecos: '', dir: '', shell: '' });
      session.announce({
        topic: 'linux.iam.user.created',
        payload: {
          deviceId: session.host.deviceId, username: name, uid, gid, home: dir, shell, kind: system ? 'system' : 'regular',
          supplementaryGroups: [], userPrivateGroupCreated: gidText === '', homeCreated: dir !== '',
        },
      });
    }
    const known = session.passwd.locate(name) as PasswdRecord;
    passwords.push({ line, name, password });
    if (shadowed && session.shadow.locate(name) === undefined && known.passwd === SHADOW_PASSWD_STRING) {
      session.shadow.update({ ...agingDefaults(session), min: session.number('PASS_MIN_DAYS', 0), max: session.number('PASS_MAX_DAYS', 10000), name, passwd: '!' });
    }
    const next = { ...known, gecos: gecos || known.gecos, dir: dir || known.dir, shell: shell || known.shell };
    if (dir !== '') makeHome(session, next, line);
    session.passwd.update(next);
    for (const [kind, what, noun] of ranges) {
      if (session[kind].locate(name) !== undefined) continue;
      const range = newSubordinateRange(session, what);
      if (range === null) {
        session.complain(`can't find subordinate ${noun} range`);
        errors += 1;
      } else session[kind].append({ name, ...range });
    }
    return undefined;
  });
  if (errors > 0) session.fail(EXIT_FAILURE, 'error detected, changes ignored');
  session.commit();
  for (const { line, name, password } of passwords) {
    const { messages, failure } = session.host.changePasswordThroughPam(session.program, name, password);
    for (const message of messages) session.warn(message.replace(/\n$/, ''));
    if (failure === null) continue;
    session.complain(`(user ${name}) pam_chauthtok() failed, error:\n${failure}`);
    session.complain(`(line ${line}, user ${name}) password not changed`);
    errors += 1;
  }
  if (errors > 0) session.fail(EXIT_FAILURE);
}

export const runChgpasswd = (host: ShadowToolHost, args: readonly string[], input: string): ShadowToolResult =>
  runTool('chgpasswd', host, (session) => chgpasswd(session, args, input));
export const runNewusers = (host: ShadowToolHost, args: readonly string[], input: string): ShadowToolResult =>
  runTool('newusers', host, (session) => newusers(session, args, input));
