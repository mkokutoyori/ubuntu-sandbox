import { IAM_PATHS } from '../iam/fs/IamPaths';
import { SHADOW_PASSWD_STRING, withMember, withoutMember, type GroupRecord } from './AccountRecords';
import { AccountSession, longOptions, runTool, type ShadowToolHost, type ShadowToolResult, type ToolInput } from './AccountSession';

const PROGRAM = 'groupmems';
const EXIT_USAGE = 1;
const EXIT_GROUP_FILE = 2;
const EXIT_NOT_ROOT = 3;
const EXIT_NOT_PRIMARY = 5;
const EXIT_NOT_MEMBER = 6;
const EXIT_MEMBER_EXISTS = 7;
const EXIT_INVALID_USER = 8;
const EXIT_INVALID_GROUP = 9;

export const GROUPMEMS_USAGE = `${[
  `Usage: ${PROGRAM} [options] [action]`, '', 'Options:',
  "  -g, --group groupname         change groupname instead of the user's group",
  '                                (root only)',
  '  -R, --root CHROOT_DIR         directory to chroot into', '',
  'Actions:',
  '  -a, --add username            add username to the members of the group',
  '  -d, --delete username         remove username from the members of the group',
  '  -h, --help                    display this help message and exit',
  '  -p, --purge                   purge all members from the group',
  '  -l, --list                    list the members of the group',
].join('\n')}\n`;

const LONG = longOptions([
  ['add', 'a', true], ['delete', 'd', true], ['group', 'g', true], ['help', 'h', false], ['list', 'l', false], ['purge', 'p', false], ['root', 'R', true],
]);

function ownGroup(session: AccountSession): string | null {
  const { uid } = session.host.caller();
  const user = session.passwd.records.find((record) => record.uid === uid);
  const group = session.group.records.find((record) => record.gid === user?.gid);
  return user !== undefined && group?.name === user.name ? user.name : null;
}

type NamesEdit = (names: readonly string[]) => string[];

function change(session: AccountSession, group: GroupRecord, editMembers: NamesEdit, editAdmins: NamesEdit): void {
  const members = editMembers(group.members);
  const next = { ...group, members };
  if (session.present('gshadow')) {
    const known = session.gshadow.locate(group.name);
    session.gshadow.update(known === undefined
      ? { name: group.name, passwd: group.passwd, admins: [], members: [...members] }
      : { ...known, admins: editAdmins(known.admins), members: editMembers(known.members) });
    if (known === undefined) next.passwd = SHADOW_PASSWD_STRING;
  }
  session.group.update(next);
  for (const user of new Set([...group.members, ...members])) {
    if (group.members.includes(user) === members.includes(user)) continue;
    session.announce({
      topic: 'linux.iam.group.membership-changed',
      payload: { deviceId: session.host.deviceId, groupName: group.name, gid: group.gid, username: user, action: members.includes(user) ? 'added' : 'removed' },
    });
  }
}

function main(session: AccountSession, args: readonly string[]): void {
  const usage = (status: number): never => session.usage(status, GROUPMEMS_USAGE);
  const { seen, operands } = session.options(args, 'a:d:g:hlpR:', LONG, usage, EXIT_USAGE);
  session.applyRoots(seen);
  if (seen.some(({ letter }) => letter === 'h')) usage(0);
  session.settleOptions();
  const actions = seen.filter(({ letter }) => 'adlp'.includes(letter));
  if (actions.length > 1 || operands.length > 0) usage(EXIT_USAGE);
  const action = actions.at(0);
  const subject = action?.argument ?? '';
  if (action?.letter === 'a' && session.passwd.locate(subject) === undefined) session.fail(EXIT_INVALID_USER, `user '${subject}' does not exist`);
  const lists = action?.letter === 'l';
  const named = seen.filter(({ letter }) => letter === 'g').at(-1)?.argument;
  const name = named ?? ownGroup(session);
  const isRoot = session.host.caller().uid === 0;
  if (!lists && name === null) session.fail(EXIT_NOT_PRIMARY, 'your groupname does not match your username');
  if (!lists && named !== undefined && !isRoot) session.fail(EXIT_NOT_ROOT, 'only root can use the -g/--group option');
  if (lists) {
    if (!isRoot && session.present('gshadow')) session.fail(EXIT_GROUP_FILE, `cannot open ${session.shown(IAM_PATHS.gshadow)}`);
  } else {
    session.authenticate(PROGRAM, 1);
    session.open('group', EXIT_GROUP_FILE);
    if (session.present('gshadow')) session.open('gshadow', EXIT_GROUP_FILE);
  }
  const group = session.group.locate(name ?? '');
  if (group === undefined) session.fail(EXIT_INVALID_GROUP, `group '${name}' does not exist in ${session.shown(IAM_PATHS.group)}`);
  if (lists) {
    if (group.members.length > 0) session.print(`${group.members.join('  ')} `);
    return;
  }
  if (action?.letter === 'a') {
    if (group.members.includes(subject)) session.fail(EXIT_MEMBER_EXISTS, `user '${subject}' is already a member of '${group.name}'`);
    change(session, group, (names) => withMember(names, subject), (names) => [...names]);
  } else if (action?.letter === 'd') {
    if (!group.members.includes(subject)) session.fail(EXIT_NOT_MEMBER, `user '${subject}' is not a member of '${group.name}'`);
    const without: NamesEdit = (names) => withoutMember(names, subject);
    change(session, group, without, without);
  } else if (action?.letter === 'p') change(session, group, () => [], () => []);
  session.commit();
}

export function runGroupmems(host: ShadowToolHost, args: readonly string[], input?: ToolInput): ShadowToolResult {
  return runTool(PROGRAM, host, (session) => main(session, args), input);
}
