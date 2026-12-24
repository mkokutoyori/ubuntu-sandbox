import { IAM_PATHS } from '../iam/fs/IamPaths';
import { SHADOW_PASSWD_STRING, withMember, withoutMember, type GshadowRecord } from './AccountRecords';
import { AccountSession, E_BAD_ARG, E_USAGE, longOptions, runTool, type ShadowToolHost, type ShadowToolResult, type ToolInput } from './AccountSession';

const PROGRAM = 'gpasswd';
const E_NOPERM = 1;
const E_GSHADOW_NOTFOUND = 17;
const RETRIES = 3;
const EXTRAUSERS = '\u0003';

export const GPASSWD_USAGE = `${[
  `Usage: ${PROGRAM} [option] GROUP`, '', 'Options:',
  '  -a, --add USER                add USER to GROUP',
  '  -d, --delete USER             remove USER from GROUP',
  '  -h, --help                    display this help message and exit',
  '  -Q, --root CHROOT_DIR         directory to chroot into',
  "  -r, --remove-password         remove the GROUP's password",
  '  -R, --restrict                restrict access to GROUP to its members',
  '  -M, --members USER,...        set the list of members of GROUP',
  '      --extrausers              use the extra users database',
  '  -A, --administrators ADMIN,...',
  '                                set the list of administrators for GROUP',
  'Except for the -A and -M options, the options cannot be combined.',
].join('\n')}\n`;

const LONG = longOptions([
  ['add', 'a', true], ['administrators', 'A', true], ['delete', 'd', true], ['help', 'h', false], ['members', 'M', true], ['root', 'Q', true],
  ['remove-password', 'r', false], ['restrict', 'R', false], ['extrausers', EXTRAUSERS, false],
]);

const listOf = (names: string): string[] => (names === '' ? [] : names.split(','));

function requireUsers(session: AccountSession, names: string): void {
  const unknown = listOf(names).filter((name) => name !== '' && session.passwd.locate(name) === undefined);
  for (const name of unknown) session.complain(`user '${name}' does not exist`);
  if (unknown.length > 0) session.fail(E_BAD_ARG);
}

function newPassword(session: AccountSession, group: string): string {
  if (!session.onTerminal) session.fail(E_NOPERM, 'Not a tty');
  session.print(`Changing the password for group ${group}`);
  for (let attempt = 1; attempt <= RETRIES; attempt++) {
    const first = session.ask('New Password: ', true);
    const second = session.ask('Re-enter new password: ', true);
    if (first === null || second === null) session.fail(E_NOPERM);
    if (first === second) return session.encrypt(first);
    if (attempt < RETRIES) session.print("They don't match; try again");
  }
  return session.fail(E_NOPERM, 'Try again later');
}

function main(session: AccountSession, args: readonly string[]): void {
  const usage = (status: number): never => session.usage(status, GPASSWD_USAGE);
  const { seen, operands } = session.options(args, 'a:A:d:ghM:Q:rR', LONG, usage);
  session.applyRoots(seen, 'Q');
  const given = new Map<string, string>();
  const shadowed = session.present('gshadow');
  for (const { letter, argument } of seen) {
    if (letter === 'a' && session.passwd.locate(argument) === undefined) session.fail(E_BAD_ARG, `user '${argument}' does not exist`);
    if (letter === 'A' && !shadowed) session.fail(E_GSHADOW_NOTFOUND, 'shadow group passwords required for -A');
    if (letter === 'A' || letter === 'M') requireUsers(session, argument);
    if (letter === 'h') usage(0);
    if (letter === EXTRAUSERS) session.useExtraUsers();
    given.set(letter, argument);
  }
  session.settleOptions();
  const exclusive = ['a', 'd', 'r', 'R'].filter((letter) => given.has(letter)).length + (given.has('A') || given.has('M') ? 1 : 0);
  if (exclusive > 1 || operands.length !== 1) usage(E_USAGE);
  const [name] = operands;
  const group = session.group.locate(name);
  if (group === undefined) session.fail(E_BAD_ARG, `group '${name}' does not exist in ${session.shown(IAM_PATHS.group)}`);
  const next = { ...group };
  const shadow: GshadowRecord = { ...(shadowed ? session.gshadow.locate(name) : undefined) ?? { name, passwd: group.passwd, admins: [], members: [...group.members] } };
  if (shadowed && session.gshadow.locate(name) === undefined) next.passwd = SHADOW_PASSWD_STRING;

  const caller = session.host.caller();
  const me = caller.name;
  const added = given.get('a');
  const removed = given.get('d');
  const admins = given.get('A');
  const members = given.get('M');
  const reports: [failure: string, success: string][] = [];
  if (added !== undefined) reports.push([`${me} failed to add user ${added} to group ${name}`, `user ${added} added by ${me} to group ${name}`]);
  else if (removed !== undefined) reports.push([`${me} failed to remove user ${removed} from group ${name}`, `user ${removed} removed by ${me} from group ${name}`]);
  else if (given.has('r')) reports.push([`${me} failed to remove password of group ${name}`, `password of group ${name} removed by ${me}`]);
  else if (given.has('R')) reports.push([`${me} failed to restrict access to group ${name}`, `access to group ${name} restricted by ${me}`]);
  else if (admins !== undefined || members !== undefined) {
    if (admins !== undefined) reports.push([`${me} failed to set the administrators of group ${name} to ${admins}`, `administrators of group ${name} set by ${me} to ${admins}`]);
    if (members !== undefined) reports.push([`${me} failed to set the members of group ${name} to ${members}`, `members of group ${name} set by ${me} to ${members}`]);
  } else reports.push([`${me} failed to change password of group ${name}`, `password of group ${name} changed by ${me}`]);

  if (caller.uid !== 0 && (admins !== undefined || members !== undefined || !shadowed || !shadow.admins.includes(me))) {
    session.complain('Permission denied.');
    for (const [failure] of reports) session.log(`${failure}: Permission denied`, 'err');
    session.fail(E_NOPERM);
  }

  const setSecret = (secret: string): void => {
    if (shadowed) { next.passwd = SHADOW_PASSWD_STRING; shadow.passwd = secret; } else next.passwd = secret;
  };
  if (given.has('r')) setSecret('');
  else if (given.has('R')) setSecret('!');
  else if (added !== undefined) {
    session.print(`Adding user ${added} to group ${name}`);
    next.members = withMember(next.members, added);
    shadow.members = withMember(shadow.members, added);
  } else if (removed !== undefined) {
    session.print(`Removing user ${removed} from group ${name}`);
    if (!next.members.includes(removed) && !shadow.members.includes(removed)) session.fail(E_BAD_ARG, `user '${removed}' is not a member of '${name}'`);
    next.members = withoutMember(next.members, removed);
    shadow.members = withoutMember(shadow.members, removed);
  } else if (admins !== undefined || members !== undefined) {
    if (admins !== undefined) shadow.admins = listOf(admins);
    if (members !== undefined) {
      next.members = listOf(members);
      shadow.members = listOf(members);
    }
  } else setSecret(newPassword(session, name));

  session.open('group', E_NOPERM, true);
  if (shadowed) session.open('gshadow', E_NOPERM, true);
  session.group.update(next);
  if (shadowed) session.gshadow.update(shadow);
  for (const [, success] of reports) session.log(success);
  for (const user of new Set([...group.members, ...next.members])) {
    if (group.members.includes(user) === next.members.includes(user)) continue;
    session.announce({
      topic: 'linux.iam.group.membership-changed',
      payload: { deviceId: session.host.deviceId, groupName: name, gid: group.gid, username: user, action: next.members.includes(user) ? 'added' : 'removed' },
    });
  }
  session.commit();
}

export function runGpasswd(host: ShadowToolHost, args: readonly string[], input?: ToolInput): ShadowToolResult {
  return runTool(PROGRAM, host, (session) => main(session, args), input);
}
