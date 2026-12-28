/**
 * Windows net user / net localgroup commands.
 *
 * Implements the full `net user` and `net localgroup` command set:
 *   - net user                        → list all users
 *   - net user <name>                 → view user details
 *   - net user <name> <pw> /add       → create user
 *   - net user <name> /delete         → delete user
 *   - net user <name> /active:yes|no  → enable/disable
 *   - net user <name> /fullname:"x"   → set full name
 *   - net user <name> /comment:"x"    → set comment
 *   - net user <name> <pw>            → change password
 *   - net localgroup                  → list all groups
 *   - net localgroup <name>           → view group members
 *   - net localgroup <name> /add      → create group
 *   - net localgroup <name> /delete   → delete group
 *   - net localgroup <name> <user> /add    → add member
 *   - net localgroup <name> <user> /delete → remove member
 */

import { netErrorWithHelp, systemError } from './WinNetMessages';
import { ZonedDate } from '@/network/core/time/ZonedDate';
import { formatDotNetDate } from '@/powershell/runtime/dotnetDateFormat';
import { describeCountryCode, PASSWORD_POLICY_VIOLATION, type WindowsUserManager } from './WindowsUserManager';
import { describeLogonHours, type LogonHours } from './WindowsLogonHours';
import { listDomainGroupNames, listDomainUserNames, readDomainGroup, readDomainUser, type DomainDirectory } from './domain/DomainAccountQueries';
import type { RegionalFormats } from './WindowsRegionalSettings';
import { renderGrid, renderKeyValue } from '../shells/cli/TextTable';
import type { DirectoryStore } from './server/ad/DirectoryStore';

const ACCESS_DENIED = systemError(5);

const NET_MESSAGE_CODES: ReadonlyMap<string, number> = new Map([
  ['The user name could not be found.', 2221],
  ['The account already exists.', 2224],
  ['The user name or group name parameter is invalid.', 2202],
  ['The password of this user cannot be changed.', 2243],
  ['The password of this user is too recent to change.', 2246],
  ['The specified network password is not correct.', 86],
  ['The command syntax is invalid.', 3500],
  [PASSWORD_POLICY_VIOLATION, 2245],
]);

function netError(message: string): string {
  if (message === 'Access is denied.') return ACCESS_DENIED;
  const code = NET_MESSAGE_CODES.get(message);
  if (code !== undefined) return `${message}\n\nMore help is available by typing NET HELPMSG ${code}.`;
  return `System error.\n\n${message}`;
}

const USER_OPTIONS = [
  'active', 'comment', 'countrycode', 'expires', 'fullname', 'homedir', 'passwordchg',
  'passwordreq', 'profilepath', 'scriptpath', 'times', 'usercomment', 'workstations',
] as const;

type UserOption = typeof USER_OPTIONS[number];

function resolveOption(switchName: string): UserOption | null {
  const lower = switchName.toLowerCase();
  const exact = USER_OPTIONS.find((option) => option === lower);
  if (exact !== undefined) return exact;
  const matches = USER_OPTIONS.filter((option) => option.startsWith(lower));
  return lower !== '' && matches.length === 1 ? matches[0] : null;
}

export interface NetUserContext {
  promptedPassword?: () => string | null;
  hostname: string;
  userManager: WindowsUserManager;
  timezone?: string;
  now: () => Date;
  domainName: () => string;
  openDomainDirectory: () => DomainDirectory | null;
  /** Non-null only on a promoted DC (`Install-ADDSForest` succeeded) — backs `net user /domain` (PRD-Windows-Server.md §5 P5). */
  directoryStore?: DirectoryStore | null;
  enumerated?: (kind: 'user-groups' | 'group-members', target: string) => void;
}

// ─── net user ─────────────────────────────────────────────────────

export function cmdNetUser(ctx: NetUserContext, args: string[]): string {
  if (args.length === 0) {
    return formatUserList(ctx);
  }

  const flags = new Map<string, string>();
  const options: Array<[UserOption, string]> = [];
  const positional: string[] = [];
  let domain = false;

  for (const arg of args) {
    const lower = arg.toLowerCase();
    if (lower === '/add') flags.set('add', 'true');
    else if (lower === '/delete') flags.set('delete', 'true');
    else if (lower === '/domain') domain = true;
    else if (arg.startsWith('/')) {
      const colon = arg.indexOf(':');
      const option = resolveOption(colon === -1 ? arg.slice(1) : arg.slice(1, colon));
      if (option === null || colon === -1) return netError('The command syntax is invalid.');
      options.push([option, stripQuotes(arg.slice(colon + 1))]);
    } else {
      positional.push(arg);
    }
  }

  // `net user [name] /domain` — real AD DS scope: view/list only (creation and
  // deletion of domain accounts go through the modern New-ADUser/Remove-ADUser
  // cmdlets, which is the real-world convention this simulator mirrors).
  if (domain) {
    const username = positional[0];
    return askDomain(ctx, (directory) => (username ? formatDomainUserDetails(ctx, directory, username) : formatDomainUserList(directory)));
  }

  const username = positional[0];
  if (!username) return 'The syntax of this command is:\n\nNET USER [username [password | *] [options]] [/DOMAIN]\n         username {password | *} /ADD [options] [/DOMAIN]\n         username [/DELETE] [/DOMAIN]';

  const password = positional[1] === PROMPTED_PASSWORD ? ctx.promptedPassword?.() ?? '' : positional[1];

  const applyOptions = (): string => {
    for (const [option, value] of options) {
      const failure = ctx.userManager.setUserProperty(username, option, value);
      if (failure) return netError(failure);
    }
    return '';
  };

  if (flags.has('add')) {
    for (const [option, value] of options) {
      const invalid = ctx.userManager.validateUserOption(option, value);
      if (invalid) return netError(invalid);
    }
    const failure = ctx.userManager.createUser(username, password || '', { fullName: new Map(options).get('fullname') });
    if (failure) return netError(failure);
    ctx.userManager.addGroupMember('Users', username);
    const optionFailure = applyOptions();
    if (optionFailure) return optionFailure;
    return 'The command completed successfully.';
  }

  if (flags.has('delete')) {
    if (!ctx.userManager.isCurrentUserAdmin()) return ACCESS_DENIED;
    const failure = ctx.userManager.deleteUser(username);
    if (failure) return netError(failure);
    return 'The command completed successfully.';
  }

  if (options.length > 0 || positional.length >= 2) {
    const optionFailure = applyOptions();
    if (optionFailure) return optionFailure;
    if (positional.length >= 2) {
      const failure = ctx.userManager.setUserProperty(username, 'password', password);
      if (failure) return netError(failure);
    }
    return 'The command completed successfully.';
  }

  return formatUserDetails(ctx, username);
}

const PROMPTED_PASSWORD = '*';

const NET_GROUP_SYNTAX = 'The syntax of this command is:\n\nNET GROUP [groupname [/COMMENT:"text"]] [/DOMAIN]\n          groupname {/ADD [/COMMENT:"text"] | /DELETE}  [/DOMAIN]\n          groupname username [...] {/ADD | /DELETE} [/DOMAIN]';
const NET_GROUP_NOT_ON_DC = netErrorWithHelp(3515);
const NET_GROUP_NOT_FOUND = netErrorWithHelp(2220);
const NET_GROUP_EXISTS = netErrorWithHelp(2223);
const NET_GROUP_USER_NOT_FOUND = netErrorWithHelp(2221);
const NET_GROUP_ALREADY_MEMBER = netErrorWithHelp(2236);
const NET_GROUP_NOT_MEMBER = netErrorWithHelp(2237);
const NET_GROUP_DONE = 'The command completed successfully.';

export function cmdNetGroup(ctx: NetUserContext, args: string[]): string {
  const store = ctx.directoryStore;
  const flags = new Set<string>();
  const positional: string[] = [];
  let comment: string | null = null;
  for (const arg of args) {
    const lower = arg.toLowerCase();
    if (lower === '/add' || lower === '/delete' || lower === '/domain') flags.add(lower.slice(1));
    else if (lower.startsWith('/comment:')) comment = stripQuotes(arg.slice(9));
    else if (arg.startsWith('/')) return netError('The command syntax is invalid.');
    else positional.push(arg);
  }
  if (flags.has('add') && flags.has('delete')) return netError('The command syntax is invalid.');

  const [groupName, ...memberNames] = positional;
  const mutating = flags.has('add') || flags.has('delete') || comment !== null;
  if (!store) {
    if (!flags.has('domain')) return NET_GROUP_NOT_ON_DC;
    if (mutating) return systemError(1355);
    if (memberNames.length > 0) return NET_GROUP_SYNTAX;
    return askDomain(ctx, (directory) => (groupName ? formatDomainGroup(ctx, directory, groupName) : formatDomainGroupList(directory)));
  }

  if (!groupName) {
    if (mutating) return NET_GROUP_SYNTAX;
    return askDomain(ctx, formatDomainGroupList);
  }

  const group = store.getGroup(groupName);
  if (mutating && !ctx.userManager.isCurrentUserAdmin()) return ACCESS_DENIED;

  if (memberNames.length > 0) {
    if (!flags.has('add') && !flags.has('delete')) return NET_GROUP_SYNTAX;
    if (!group) return NET_GROUP_NOT_FOUND;
    for (const member of memberNames) {
      if (!store.getUser(member)) return NET_GROUP_USER_NOT_FOUND;
      const isMember = group.members.some(m => m.toLowerCase() === member.toLowerCase());
      if (flags.has('add') && isMember) return NET_GROUP_ALREADY_MEMBER;
      if (flags.has('delete') && !isMember) return NET_GROUP_NOT_MEMBER;
    }
    const result = flags.has('add') ? store.addGroupMembers(group.sam, memberNames) : store.removeGroupMembers(group.sam, memberNames);
    return result.ok ? NET_GROUP_DONE : netError(result.message);
  }

  if (flags.has('add')) {
    if (group) return NET_GROUP_EXISTS;
    const created = store.newGroup(groupName, 'Global');
    if (!created.ok) return netError(created.message);
    if (comment !== null && comment !== '') store.setGroupAttributes(groupName, { description: comment });
    return NET_GROUP_DONE;
  }

  if (!group) return NET_GROUP_NOT_FOUND;

  if (flags.has('delete')) {
    const removed = store.removeGroup(group.sam);
    return removed.ok ? NET_GROUP_DONE : netError(removed.message);
  }

  if (comment !== null) {
    const updated = store.setGroupAttributes(group.sam, { description: comment });
    return updated.ok ? NET_GROUP_DONE : netError(updated.message);
  }

  return askDomain(ctx, (directory) => formatDomainGroup(ctx, directory, group.sam));
}

// ─── net localgroup ────────────────────────────────────────────────

export function cmdNetLocalgroup(ctx: NetUserContext, args: string[]): string {
  if (args.length === 0) {
    return formatGroupList(ctx);
  }

  const flags = new Map<string, string>();
  const positional: string[] = [];

  for (const arg of args) {
    if (arg.toLowerCase() === '/add') flags.set('add', 'true');
    else if (arg.toLowerCase() === '/delete') flags.set('delete', 'true');
    else if (arg.toLowerCase().startsWith('/comment:')) flags.set('comment', stripQuotes(arg.substring(9)));
    else positional.push(arg);
  }

  const groupName = positional[0];
  if (!groupName) return 'The syntax of this command is:\n\nNET LOCALGROUP [groupname [/COMMENT:"text"]] [/DOMAIN]\n               groupname {/ADD [/COMMENT:"text"] | /DELETE} [/DOMAIN]\n               groupname name [...] {/ADD | /DELETE} [/DOMAIN]';

  const memberName = positional[1];

  // net localgroup <name> <member> /add
  if (flags.has('add') && memberName) {
    if (!ctx.userManager.isCurrentUserAdmin()) return ACCESS_DENIED;
    const err = ctx.userManager.addGroupMember(groupName, memberName);
    if (err) {
      if (err.includes('was not found')) return `System error.\n\nThe user name could not be found.`;
      if (err.includes('already a member')) return `System error.\n\nThe specified account name is already a member of the group.`;
      return netError(err);
    }
    return 'The command completed successfully.';
  }

  // net localgroup <name> /add (create group)
  if (flags.has('add') && !memberName) {
    if (!ctx.userManager.isCurrentUserAdmin()) return ACCESS_DENIED;
    const desc = flags.get('comment') || '';
    const err = ctx.userManager.createGroup(groupName, desc);
    if (err) return netError(err);
    return 'The command completed successfully.';
  }

  // net localgroup <name> <member> /delete
  if (flags.has('delete') && memberName) {
    if (!ctx.userManager.isCurrentUserAdmin()) return ACCESS_DENIED;
    const err = ctx.userManager.removeGroupMember(groupName, memberName);
    if (err) return netError(err);
    return 'The command completed successfully.';
  }

  // net localgroup <name> /delete (delete group)
  if (flags.has('delete') && !memberName) {
    if (!ctx.userManager.isCurrentUserAdmin()) return ACCESS_DENIED;
    const err = ctx.userManager.deleteGroup(groupName);
    if (err) return netError(err);
    return 'The command completed successfully.';
  }

  // net localgroup <name> (view members)
  return formatGroupMembers(ctx, groupName);
}

// ─── Formatting ────────────────────────────────────────────────────

const NET_RULE = '-'.repeat(79);
const LIST_COLUMNS = 3;
const LIST_CELL_WIDTH = 25;

function byName(left: string, right: string): number {
  return left.toLowerCase().localeCompare(right.toLowerCase());
}

function formatNetList(title: string, names: readonly string[]): string {
  return [
    '',
    title,
    '',
    NET_RULE,
    ...renderGrid([...names].sort(byName), { columns: LIST_COLUMNS, cellWidth: LIST_CELL_WIDTH }),
    'The command completed successfully.',
  ].join('\n');
}

function formatUserList(ctx: NetUserContext): string {
  return formatNetList(`User accounts for \\\\${ctx.hostname}`, ctx.userManager.getAllUsers().map(u => u.name));
}

function userDate(d: Date, formats: RegionalFormats, zone?: string): string {
  return formatDotNetDate(ZonedDate.in(d.getTime(), zone), `${formats.shortDate} ${formats.timeFormat}`);
}

const DETAIL_LABEL_WIDTH = 29;

interface UserDetails {
  readonly name: string;
  readonly fullName: string;
  readonly comment: string;
  readonly userComment: string;
  readonly countryCode: number;
  readonly enabled: boolean;
  readonly lockedOut: boolean;
  readonly accountExpires: Date | null;
  readonly accountExpiresZone: string | undefined;
  readonly passwordLastSet: Date;
  readonly passwordExpires: Date | null;
  readonly minimumPasswordAgeDays: number;
  readonly passwordRequired: boolean;
  readonly mayChangePassword: boolean;
  readonly workstations: readonly string[];
  readonly scriptPath: string;
  readonly profilePath: string;
  readonly homeDirectory: string;
  readonly lastLogon: Date | null;
  readonly logonHours: LogonHours | undefined;
  readonly localGroups: readonly string[];
  readonly globalGroups: readonly string[];
}

const MEMBERSHIP_COLUMNS = 2;
const MEMBERSHIP_NAME_WIDTH = 21;

function membershipCells(names: readonly string[]): string {
  return renderGrid(names.map((name) => `*${name.slice(0, MEMBERSHIP_NAME_WIDTH)}`), {
    columns: MEMBERSHIP_COLUMNS, cellWidth: MEMBERSHIP_NAME_WIDTH + 1,
  }).join('\n');
}

function renderUserDetails(ctx: NetUserContext, user: UserDetails): string {
  const formats = ctx.userManager.regionalFormats();
  const local = (date: Date): string => userDate(date, formats, ctx.timezone);
  const entries: Array<readonly [string, string]> = [
    ['User name', user.name],
    ['Full Name', user.fullName],
    ['Comment', user.comment],
    ["User's comment", user.userComment],
    ['Country/region code', describeCountryCode(user.countryCode)],
    ['Account active', !user.enabled ? 'No' : user.lockedOut ? 'Locked' : 'Yes'],
    ['Account expires', user.accountExpires ? userDate(user.accountExpires, formats, user.accountExpiresZone) : 'Never'],
    ['', ''],
    ['Password last set', local(user.passwordLastSet)],
    ['Password expires', user.passwordExpires === null ? 'Never' : local(user.passwordExpires)],
    ['Password changeable', local(new Date(user.passwordLastSet.getTime() + user.minimumPasswordAgeDays * 86_400_000))],
    ['Password required', user.passwordRequired ? 'Yes' : 'No'],
    ['User may change password', user.mayChangePassword ? 'Yes' : 'No'],
    ['', ''],
    ['Workstations allowed', user.workstations.length === 0 ? 'All' : user.workstations.join(',')],
    ['Logon script', user.scriptPath],
    ['User profile', user.profilePath],
    ['Home directory', user.homeDirectory],
    ['Last logon', user.lastLogon ? local(user.lastLogon) : 'Never'],
    ['', ''],
    ['Logon hours allowed', describeLogonHours(user.logonHours).join('\n')],
    ['', ''],
    ['Local Group Memberships', membershipCells(user.localGroups)],
    ['Global Group memberships', membershipCells(user.globalGroups.length === 0 ? ['None'] : user.globalGroups)],
  ];
  return [
    ...renderKeyValue(entries, { labelWidth: DETAIL_LABEL_WIDTH, separator: '' }),
    'The command completed successfully.',
  ].join('\n');
}

function formatUserDetails(ctx: NetUserContext, username: string): string {
  const user = ctx.userManager.getUser(username);
  if (!user) return netError('The user name could not be found.');

  const groups = ctx.userManager.getGroupsForUser(user.name);
  ctx.enumerated?.('user-groups', user.name);
  const expiresAt = ctx.userManager.passwordExpiresAt(user.name);
  return renderUserDetails(ctx, {
    name: user.name,
    fullName: user.fullName,
    comment: user.description,
    userComment: user.userComment ?? '',
    countryCode: user.countryCode ?? 0,
    enabled: user.enabled,
    lockedOut: ctx.userManager.isLockedOut(user.name),
    accountExpires: user.accountExpires ?? null,
    accountExpiresZone: 'UTC',
    passwordLastSet: user.passwordLastSet ?? ctx.now(),
    passwordExpires: expiresAt === null ? null : new Date(expiresAt),
    minimumPasswordAgeDays: ctx.userManager.passwordMinimumAgeDays(),
    passwordRequired: user.passwordRequired,
    mayChangePassword: user.userMayChangePassword,
    workstations: user.workstations ?? [],
    scriptPath: user.scriptPath ?? '',
    profilePath: user.profilePath ?? '',
    homeDirectory: user.homeDirectory ?? '',
    lastLogon: user.lastLogon ?? null,
    logonHours: user.logonHours,
    localGroups: groups.map((g) => g.name),
    globalGroups: [],
  });
}

function askDomain(ctx: NetUserContext, answer: (directory: DomainDirectory) => string): string {
  const heading = ctx.directoryStore ? '' : `The request will be processed at a domain controller for domain ${ctx.domainName()}.\n\n`;
  const directory = ctx.openDomainDirectory();
  if (directory === null) return heading + systemError(1355);
  const text = answer(directory);
  directory.close();
  return heading + (heading === '' ? text : text.replace(/^\n/, ''));
}

function formatDomainUserList(directory: DomainDirectory): string {
  return formatNetList(`User accounts for \\\\${directory.controllerName}`, listDomainUserNames(directory));
}

function formatDomainUserDetails(ctx: NetUserContext, directory: DomainDirectory, username: string): string {
  const user = readDomainUser(directory, username);
  if (user === null) return netError('The user name could not be found.');
  const now = ctx.now();
  return renderUserDetails(ctx, {
    ...user,
    name: user.sam,
    accountExpiresZone: ctx.timezone,
    passwordLastSet: user.passwordLastSet ?? now,
    passwordExpires: user.passwordLastSet === null ? now : user.passwordExpires,
    logonHours: undefined,
  });
}

function formatDomainGroupList(directory: DomainDirectory): string {
  return formatNetList(`Group Accounts for \\\\${directory.controllerName}`, listDomainGroupNames(directory).map((name) => `*${name}`));
}

function formatDomainGroup(ctx: NetUserContext, directory: DomainDirectory, name: string): string {
  const group = readDomainGroup(directory, name);
  if (group === null) return NET_GROUP_NOT_FOUND;
  ctx.enumerated?.('group-members', group.sam);
  return [
    ...renderKeyValue([['Group name', group.sam], ['Comment', group.comment]], { labelWidth: 14 }),
    '',
    'Members',
    '',
    NET_RULE,
    ...renderGrid([...group.members].sort(byName), { columns: LIST_COLUMNS, cellWidth: LIST_CELL_WIDTH }),
    NET_GROUP_DONE,
  ].join('\n');
}

function formatGroupList(ctx: NetUserContext): string {
  const names = ctx.userManager.getAllGroups().map(g => `*${g.name}`);
  return [
    '',
    `Aliases for \\\\${ctx.hostname}`,
    '',
    NET_RULE,
    ...[...names].sort(byName),
    'The command completed successfully.',
  ].join('\n');
}

function formatGroupMembers(ctx: NetUserContext, groupName: string): string {
  const { members, error } = ctx.userManager.getGroupMembers(groupName);
  if (error) {
    return `The specified group could not be found.\n\nMore help is available by typing NET HELPMSG 3711.`;
  }
  const group = ctx.userManager.getGroup(groupName)!;
  ctx.enumerated?.('group-members', group.name);

  const lines: string[] = [
    ...renderKeyValue([['Alias name', group.name], ['Comment', group.description]], { labelWidth: 14 }),
    '',
  ];
  lines.push('Members');
  lines.push('');
  lines.push(NET_RULE);
  for (const member of members) {
    lines.push(member);
  }
  lines.push('The command completed successfully.');
  return lines.join('\n');
}

function stripQuotes(s: string): string {
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  return s;
}
