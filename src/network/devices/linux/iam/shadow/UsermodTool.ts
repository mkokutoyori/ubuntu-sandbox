import { IAM_PATHS } from '../fs/IamPaths';
import { parseIdRange, withoutRange, withRange, type IdRange } from '../fs/SubordinateIds';
import { USERMOD_USAGE } from './ShadowUsage';
import { NO_DATE, strtoday } from './ShadowDates';
import { chownTree, copyLastlogRecord } from './AccountRemains';
import {
  E_BAD_ARG, E_BUSY, E_HOMEDIR, E_ID_IN_USE, E_NAME_IN_USE, E_NOTFOUND, E_SUCCESS, E_USAGE,
  GROUP_FILES, PASSWD_FILES, SUBGID_FILE, SUBUID_FILE, isValidAccountName, isValidField, letter, parseUsableId,
  type AccountFile, type ShadowRun, type ShadowTool,
} from './ShadowToolKit';
import { strtolWhole } from '@/network/core/CRuntime';
import type { UserEntry } from '../LinuxUserAccount';

const LONG_OPTIONS = [
  letter('append', 'a', 0), letter('badnames', 'b', 0), letter('comment', 'c'), letter('home', 'd'), letter('expiredate', 'e'),
  letter('inactive', 'f'), letter('gid', 'g'), letter('groups', 'G'), letter('help', 'h', 0), letter('login', 'l'),
  letter('lock', 'L', 0), letter('move-home', 'm', 0), letter('non-unique', 'o', 0), letter('password', 'p'), letter('root', 'R'),
  letter('prefix', 'P'), letter('shell', 's'), letter('uid', 'u'), letter('unlock', 'U', 0), letter('add-subuids', 'v'),
  letter('del-subuids', 'V'), letter('add-subgids', 'w'), letter('del-subgids', 'W'), letter('selinux-user', 'Z'),
];

const PASSWORDLESS = "unlocking the user's password would result in a passwordless account.\n"
  + "You should set a password with usermod -p to unlock this user's password.";

interface SubordinateEdits { readonly added: IdRange[]; readonly removed: IdRange[] }

interface Request {
  append: boolean;
  badNames: boolean;
  moveHome: boolean;
  nonUnique: boolean;
  lock: boolean;
  unlock: boolean;
  comment?: string;
  home?: string;
  shell?: string;
  password?: string;
  name?: string;
  expire?: number;
  inactive?: number;
  gid?: number;
  uid?: number;
  groups?: string[];
  readonly uids: SubordinateEdits;
  readonly gids: SubordinateEdits;
}

function field(run: ShadowRun, value: string): string {
  if (!isValidField(value)) run.fail(E_BAD_ARG, `invalid field '${value}'`);
  return value;
}

function range(run: ShadowRun, value: string, kind: 'uid' | 'gid'): IdRange {
  return parseIdRange(value) ?? run.fail(E_BAD_ARG, `invalid subordinate ${kind} range '${value}'`);
}

function expireDay(run: ShadowRun, value: string): number {
  const day = strtoday(value, run.host);
  return day < NO_DATE ? run.fail(E_BAD_ARG, `invalid date '${value}'`) : day;
}

function inactivity(run: ShadowRun, value: string): number {
  const days = strtolWhole(value, 0);
  return days === null || days < -1 ? run.fail(E_BAD_ARG, `invalid numeric argument '${value}'`) : days;
}

function readOptions(run: ShadowRun, argv: string[]): { request: Request; operands: string[]; any: boolean } {
  const request: Request = {
    append: false, badNames: false, moveHome: false, nonUnique: false, lock: false, unlock: false,
    uids: { added: [], removed: [] }, gids: { added: [], removed: [] },
  };
  let any = false;
  const operands = run.parse(argv, 'abc:d:e:f:g:G:hl:Lmop:R:s:u:UP:v:w:V:W:Z:', LONG_OPTIONS, (option, value) => {
    switch (option) {
      case 'a': request.append = true; break;
      case 'b': request.badNames = true; break;
      case 'c': request.comment = field(run, value); break;
      case 'd': request.home = field(run, value); break;
      case 'e': request.expire = expireDay(run, value); break;
      case 'f': request.inactive = inactivity(run, value); break;
      case 'g': request.gid = (run.groupNamed(value) ?? run.fail(E_NOTFOUND, `group '${value}' does not exist`)).gid; break;
      case 'G': request.groups = run.groupList(value); break;
      case 'h': run.usage(E_SUCCESS); break;
      case 'l':
        if (!request.badNames && !isValidAccountName(value)) run.fail(E_BAD_ARG, `invalid user name '${value}'`);
        request.name = value;
        break;
      case 'L': request.lock = true; break;
      case 'm': request.moveHome = true; break;
      case 'o': request.nonUnique = true; break;
      case 'p': request.password = value; break;
      case 'R': case 'P': break;
      case 's': request.shell = field(run, value); break;
      case 'u': request.uid = parseUsableId(value) ?? run.fail(E_BAD_ARG, `invalid user ID '${value}'`); break;
      case 'U': request.unlock = true; break;
      case 'v': request.uids.added.unshift(range(run, value, 'uid')); break;
      case 'V': request.uids.removed.unshift(range(run, value, 'uid')); break;
      case 'w': request.gids.added.unshift(range(run, value, 'gid')); break;
      case 'W': request.gids.removed.unshift(range(run, value, 'gid')); break;
      case 'Z': run.fail(E_BAD_ARG, '-Z requires SELinux enabled kernel'); break;
      default: run.usage(E_USAGE);
    }
    any = true;
  });
  return { request, operands, any };
}

function refuseContradictions(run: ShadowRun, request: Request): void {
  if (request.append && request.groups === undefined) run.onlyWith('-a', '-G');
  const password = request.password !== undefined;
  if ((request.lock && (password || request.unlock)) || (password && request.unlock)) run.misuse('the -L, -p, and -U flags are exclusive');
  if (request.nonUnique && request.uid === undefined) run.onlyWith('-o', '-u');
  if (request.moveHome && request.home === undefined) run.onlyWith('-m', '-d');
}

function dropWhatIsAlreadySo(request: Request, user: UserEntry): void {
  if (request.uid === user.uid) { delete request.uid; request.nonUnique = false; }
  if (request.gid === user.gid) delete request.gid;
  if (request.shell === user.shell) delete request.shell;
  if (request.name === user.username) delete request.name;
  if (request.inactive === user.inactiveDays) delete request.inactive;
  if (request.expire === user.expireDate) delete request.expire;
  if (request.home === user.home) { delete request.home; request.moveHome = false; }
  if (request.comment === user.gecos) delete request.comment;
}

const editsAny = (edits: SubordinateEdits): boolean => edits.added.length + edits.removed.length > 0;

function changesNothing(request: Request): boolean {
  const { comment, home, shell, password, name, expire, inactive, gid, uid, groups } = request;
  return [comment, home, shell, password, name, expire, inactive, gid, uid, groups].every((value) => value === undefined)
    && !request.lock && !request.unlock && !editsAny(request.uids) && !editsAny(request.gids);
}

function refuseConflicts(run: ShadowRun, request: Request): void {
  const { accounts, vfs } = run.host;
  if (request.name !== undefined && accounts.getUser(request.name) !== undefined) run.fail(E_NAME_IN_USE, `user '${request.name}' already exists`);
  if (request.uid !== undefined && !request.nonUnique && accounts.getUserByUid(request.uid) !== undefined) {
    run.fail(E_ID_IN_USE, `UID '${request.uid}' already exists`);
  }
  if (editsAny(request.uids) && !vfs.exists(IAM_PATHS.subuid)) run.fail(E_USAGE, `${IAM_PATHS.subuid} does not exist, you cannot use the flags -v or -V`);
  if (editsAny(request.gids) && !vfs.exists(IAM_PATHS.subgid)) run.fail(E_USAGE, `${IAM_PATHS.subgid} does not exist, you cannot use the flags -w or -W`);
}

function editSubordinates(run: ShadowRun, path: string, owner: string, edits: SubordinateEdits): void {
  if (!editsAny(edits)) return;
  let text = run.host.vfs.readFile(path) ?? '';
  for (const removed of edits.removed) text = withoutRange(text, owner, removed);
  for (const added of edits.added) text = withRange(text, owner, added);
  run.host.accounts.writeSubordinates(path, text);
}

function moveHome(run: ShadowRun, request: Request, user: UserEntry): void {
  const { vfs } = run.host;
  const target = request.home!;
  if (vfs.exists(target)) run.fail(E_HOMEDIR, `directory ${target} exists`);
  const previous = vfs.resolveInode(user.home);
  if (previous === null) return;
  if (previous.type !== 'directory') {
    run.fail(E_HOMEDIR, `The previous home directory (${user.home}) was not a directory. It is not removed and no home directories are created.`);
  }
  if (!vfs.rename(user.home, target)) run.fail(E_HOMEDIR, `cannot rename directory ${user.home} to ${target}`);
  chownTree(vfs, target, user, { uid: request.uid, gid: request.gid });
}

function moveMailbox(run: ShadowRun, request: Request, user: UserEntry): void {
  const { vfs } = run.host;
  const directory = run.definition('MAIL_DIR') ?? (run.definition('MAIL_FILE') === null ? IAM_PATHS.mailSpoolDir : null);
  if (directory === null) return;
  const mailbox = `${directory}/${user.username}`;
  const inode = vfs.resolveInode(mailbox);
  if (inode === null) return;
  if (inode.uid !== user.uid) {
    run.complain(`warning: ${mailbox} not owned by ${user.username}`);
    return;
  }
  if (request.uid !== undefined) vfs.chown(mailbox, request.uid);
  if (request.name !== undefined) vfs.rename(mailbox, `${directory}/${request.name}`);
}

function followHome(run: ShadowRun, request: Request, user: UserEntry): void {
  if (request.moveHome || (request.uid === undefined && request.gid === undefined)) return;
  const home = request.home ?? user.home;
  const inode = run.host.vfs.resolveInode(home);
  if (inode === null || (inode.uid !== user.uid && inode.uid !== request.uid)) return;
  chownTree(run.host.vfs, home, user, { uid: request.uid, gid: request.gid });
}

function filesOpened(request: Request): readonly AccountFile[] {
  return [
    ...PASSWD_FILES,
    ...(request.groups !== undefined || request.name !== undefined ? GROUP_FILES : []),
    ...(editsAny(request.uids) ? [SUBUID_FILE] : []),
    ...(editsAny(request.gids) ? [SUBGID_FILE] : []),
  ];
}

function main(run: ShadowRun, argv: string[]): void {
  const { accounts } = run.host;
  const { request, operands, any } = readOptions(run, argv);
  if (operands.length !== 1) run.usage(E_USAGE);
  const [name] = operands;
  const found = accounts.getAccount(name) ?? run.fail(E_NOTFOUND, `user '${name}' does not exist`);
  const user = found.toEntry();
  if (!any) run.misuse('no options');
  refuseContradictions(run, request);
  dropWhatIsAlreadySo(request, user);
  if (changesNothing(request)) {
    run.out.printf(`${run.program}: no changes\n`);
    run.exit(E_SUCCESS);
  }
  refuseConflicts(run, request);
  const disturbs = request.uid !== undefined || request.name !== undefined || request.home !== undefined
    || request.uids.removed.length > 0 || request.gids.removed.length > 0;
  if (disturbs && run.refuseIfBusy(name, user.uid)) run.exit(E_BUSY);
  run.lock(filesOpened(request));

  if (request.unlock && found.shadowSecret === '!') {
    run.complain(PASSWORDLESS);
    request.unlock = false;
  }
  accounts.usermod(name, {
    s: request.shell, c: request.comment, d: request.home, e: request.expire, f: request.inactive,
    g: request.gid, l: request.name, p: request.password, u: request.uid, L: request.lock, U: request.unlock,
    ...(request.append ? { aG: request.groups?.join(',') } : { G: request.groups?.join(',') }),
  });
  editSubordinates(run, IAM_PATHS.subuid, name, request.uids);
  editSubordinates(run, IAM_PATHS.subgid, name, request.gids);
  if (request.moveHome) moveHome(run, request, user);
  if (request.name !== undefined || request.uid !== undefined) moveMailbox(run, request, user);
  if (request.uid !== undefined) copyLastlogRecord(run, user.uid, request.uid);
  followHome(run, request, user);
}

export const usermodTool: ShadowTool = { program: 'usermod', usage: USERMOD_USAGE, rootOption: '-R', takesPrefix: true, main };
