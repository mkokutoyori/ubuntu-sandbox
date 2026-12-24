import { hashPassword } from '@/crypto/passwords';
import { IAM_PATHS } from '../fs/IamPaths';
import { GPASSWD_USAGE } from './ShadowUsage';
import {
  E_BAD_ARG, E_PW_UPDATE, E_SUCCESS, E_USAGE, letter, type ShadowRun, type ShadowTool,
} from './ShadowToolKit';
import type { GroupChange } from '../../LinuxUserManager';
import type { GroupEntry } from '../LinuxGroup';

const E_NOPERM = E_PW_UPDATE;
const PASSWORD_ATTEMPTS = 3;

const LONG_OPTIONS = [
  letter('add', 'a'), letter('administrators', 'A'), letter('delete', 'd'), letter('help', 'h', 0), letter('members', 'M'), letter('root', 'Q'),
  letter('remove-password', 'r', 0), letter('restrict', 'R', 0),
];

interface Request {
  readonly given: Set<string>;
  user: string;
  admins: string;
  members: string;
}

const names = (list: string): string[] => (list === '' ? [] : list.split(','));

function checkUsers(run: ShadowRun, list: string): string {
  const unknown = names(list).filter((name) => name !== '' && run.host.accounts.getUser(name) === undefined);
  for (const name of unknown) run.complain(`user '${name}' does not exist`);
  return unknown.length === 0 ? list : run.exit(E_BAD_ARG);
}

interface Wording { readonly success: string; readonly failure: string }

function wording(request: Request, me: string, group: string): readonly Wording[] {
  const { given, user, admins, members } = request;
  if (given.has('a')) return [{ success: `user ${user} added by ${me} to group ${group}`, failure: `${me} failed to add user ${user} to group ${group}` }];
  if (given.has('d')) return [{ success: `user ${user} removed by ${me} from group ${group}`, failure: `${me} failed to remove user ${user} from group ${group}` }];
  if (given.has('r')) return [{ success: `password of group ${group} removed by ${me}`, failure: `${me} failed to remove password of group ${group}` }];
  if (given.has('R')) return [{ success: `access to group ${group} restricted by ${me}`, failure: `${me} failed to restrict access to group ${group}` }];
  if (!given.has('A') && !given.has('M')) {
    return [{ success: `password of group ${group} changed by ${me}`, failure: `${me} failed to change password of group ${group}` }];
  }
  return [
    ...(given.has('A') ? [{
      success: `administrators of group ${group} set by ${me} to ${admins}`, failure: `${me} failed to set the administrators of group ${group} to ${admins}`,
    }] : []),
    ...(given.has('M') ? [{
      success: `members of group ${group} set by ${me} to ${members}`, failure: `${me} failed to set the members of group ${group} to ${members}`,
    }] : []),
  ];
}

function changeAsked(run: ShadowRun, request: Request, group: GroupEntry): GroupChange {
  const { given, user, admins, members } = request;
  if (given.has('r')) return { password: '' };
  if (given.has('R')) return { password: '!' };
  if (given.has('a')) {
    run.out.printf(`Adding user ${user} to group ${group.name}\n`);
    return { members: group.members.includes(user) ? group.members : [...group.members, user] };
  }
  if (given.has('d')) {
    run.out.printf(`Removing user ${user} from group ${group.name}\n`);
    if (!group.members.includes(user)) run.fail(E_BAD_ARG, `user '${user}' is not a member of '${group.name}'`);
    return { members: group.members.filter((member) => member !== user) };
  }
  if (given.has('A') || given.has('M')) {
    return { ...(given.has('A') ? { admins: names(admins) } : {}), ...(given.has('M') ? { members: names(members) } : {}) };
  }
  return { password: hashPassword(agreedPassword(run)) };
}

function agreedPassword(run: ShadowRun): string {
  const typed = run.host.typedLines();
  if (typed.length === 0) run.fail(E_NOPERM, 'Not a tty');
  for (let at = 0; at < 2 * PASSWORD_ATTEMPTS; at += 2) {
    if (typed[at] === undefined || typed[at + 1] === undefined) run.exit(E_NOPERM);
    if (typed[at] === typed[at + 1]) return typed[at];
  }
  return run.fail(E_NOPERM, 'Try again later');
}

export function mayAdministerGroup(group: GroupEntry | undefined, caller: { readonly name: string; readonly uid: number }): boolean {
  return group !== undefined && (caller.uid === 0 || group.admins.includes(caller.name));
}

function main(run: ShadowRun, argv: string[]): void {
  const { accounts, caller } = run.host;
  const request: Request = { given: new Set(), user: '', admins: '', members: '' };
  const { given } = request;
  const operands = run.parse(argv, 'a:A:d:ghM:Q:rR', LONG_OPTIONS, (option, value) => {
    switch (option) {
      case 'a':
        request.user = value;
        if (accounts.getUser(value) === undefined) run.fail(E_BAD_ARG, `user '${value}' does not exist`);
        break;
      case 'A': request.admins = checkUsers(run, value); break;
      case 'd': request.user = value; break;
      case 'h': run.usage(E_SUCCESS); break;
      case 'M': request.members = checkUsers(run, value); break;
      case 'g': case 'Q': case 'r': case 'R': break;
      default: run.usage(E_USAGE);
    }
    given.add(option);
  });
  const exclusive = ['a', 'd', 'r', 'R'].filter((option) => given.has(option)).length + (given.has('A') || given.has('M') ? 1 : 0);
  if (exclusive > 1 || operands.length !== 1) run.usage(E_USAGE);
  const [name] = operands;
  const group = accounts.getGroup(name) ?? run.fail(E_BAD_ARG, `group '${name}' does not exist in ${IAM_PATHS.group}`);
  const lines = wording(request, caller.name, name);
  const allowed = mayAdministerGroup(group, caller) && (caller.uid === 0 || (!given.has('A') && !given.has('M')));
  if (!allowed) {
    for (const line of lines) run.log(`${line.failure}: Permission denied`);
    run.fail(E_NOPERM, 'Permission denied.');
  }
  const change = changeAsked(run, request, group);
  run.lock([[IAM_PATHS.group, E_NOPERM], [IAM_PATHS.gshadow, E_NOPERM]]);
  accounts.changeGroup(name, change);
  for (const line of lines) run.log(line.success);
}

export const gpasswdTool: ShadowTool = { program: 'gpasswd', usage: GPASSWD_USAGE, rootOption: '-Q', takesPrefix: false, setuid: true, main };
