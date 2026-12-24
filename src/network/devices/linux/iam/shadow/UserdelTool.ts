import { IAM_PATHS } from '../fs/IamPaths';
import { USERDEL_USAGE } from './ShadowUsage';
import {
  E_BAD_ARG, E_BUSY, E_HOMEDIR, E_NOTFOUND, E_SUCCESS, E_USAGE, GROUP_FILES, PASSWD_FILES, SUBGID_FILE, SUBUID_FILE, letter,
  type ShadowRun, type ShadowTool,
} from './ShadowToolKit';
import type { UserEntry } from '../LinuxUserAccount';

const LONG_OPTIONS = [
  letter('force', 'f', 0), letter('help', 'h', 0), letter('remove', 'r', 0), letter('root', 'R'), letter('prefix', 'P'), letter('selinux-user', 'Z', 0),
];

function removeMailbox(run: ShadowRun, user: UserEntry, force: boolean): number {
  const { vfs } = run.host;
  const directory = run.definition('MAIL_DIR') ?? (run.definition('MAIL_FILE') === null ? IAM_PATHS.mailSpoolDir : null);
  if (directory === null) return 0;
  const mailbox = `${directory}/${user.username}`;
  const inode = vfs.resolveInode(mailbox);
  if (inode === null) {
    run.complain(`${user.username} mail spool (${mailbox}) not found`);
    return 0;
  }
  if (!force && inode.uid !== user.uid) {
    run.complain(`${mailbox} not owned by ${user.username}, not removing`);
    run.log(`${mailbox} not owned by Success, not removed`);
    return 1;
  }
  vfs.deleteFile(mailbox);
  return 0;
}

function isInside(home: string, other: string): boolean {
  return other.startsWith(home) && ['', '/'].includes(other.charAt(home.length));
}

function removeHome(run: ShadowRun, user: UserEntry, force: boolean): number {
  const { vfs, accounts } = run.host;
  const { home, username } = user;
  const inode = vfs.resolveInode(home);
  if (inode === null) {
    run.complain(`${username} home directory (${home}) not found`);
    return 0;
  }
  if (!force) {
    if (inode.uid !== user.uid) {
      run.complain(`${home} not owned by ${username}, not removing`);
      return 1;
    }
    const inhabitant = accounts.getAllUsers().find((other) => other.username !== username && isInside(home, other.home));
    if (inhabitant !== undefined) {
      run.complain(`not removing directory ${home} (would remove home of user ${inhabitant.username})`);
      return 1;
    }
  }
  if (vfs.rmrf(home)) return 0;
  run.complain(`error removing directory ${home}`);
  return 1;
}

function main(run: ShadowRun, argv: string[]): void {
  const { accounts, vfs } = run.host;
  const given = new Set<string>();
  const operands = run.parse(argv, 'fhrR:P:Z', LONG_OPTIONS, (option) => {
    if (option === 'h') run.usage(E_SUCCESS);
    if (option === 'Z') run.fail(E_BAD_ARG, '-Z requires SELinux enabled kernel');
    if (!'frRP'.includes(option)) run.usage(E_USAGE);
    given.add(option);
  });
  if (operands.length !== 1) run.usage(E_USAGE);
  const [name] = operands;
  const user = accounts.getAccount(name)?.toEntry() ?? run.fail(E_NOTFOUND, `user '${name}' does not exist`);
  const force = given.has('f');
  if (run.refuseIfBusy(name, user.uid) && !force) run.exit(E_BUSY);
  run.lock([
    ...PASSWD_FILES, ...GROUP_FILES,
    ...(vfs.exists(IAM_PATHS.subuid) ? [SUBUID_FILE] : []),
    ...(vfs.exists(IAM_PATHS.subgid) ? [SUBGID_FILE] : []),
  ]);
  const remove = given.has('r');
  for (const complaint of accounts.removeAccount(name, { force, homeRemoved: remove })) run.complain(complaint);
  const errors = remove ? removeMailbox(run, user, force) + removeHome(run, user, force) : 0;
  const command = run.definition('USERDEL_CMD');
  if (command !== null) run.out.printf(run.host.runProgram(command, [name]));
  if (errors > 0) run.exit(E_HOMEDIR);
}

export const userdelTool: ShadowTool = { program: 'userdel', usage: USERDEL_USAGE, rootOption: '-R', takesPrefix: true, main };
