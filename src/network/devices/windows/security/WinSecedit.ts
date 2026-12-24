import { WIN32_MESSAGES } from '../Win32Messages';
import type { WindowsUserManager } from '../WindowsUserManager';
import type { WindowsAccountsPolicy } from './WindowsAccountsPolicy';
import { parseTemplate, privilegeRightsChanges, renderPrivilegeRights, renderSystemAccess, renderTemplate, systemAccessChanges, type BuiltinAccountState } from './SecurityTemplate';
import { canonicalUserRightName, type UserRightsAssignment } from './UserRights';

export interface SeceditFileIO {
  resolvePath(path: string): string;
  readFile(path: string): string | null;
  writeFile(path: string, content: string): boolean;
}

export interface SeceditContext {
  readonly isAdmin: boolean;
  readonly policy: WindowsAccountsPolicy;
  readonly users: WindowsUserManager;
  readonly rights: UserRightsAssignment;
  readonly io: SeceditFileIO;
}

const COMPLETED = [
  'The task has completed successfully.',
  'See log %windir%\\security\\logs\\scesrv.log for detail info.',
].join('\n');

const SYNTAX = [
  'secedit /analyze /db <database file name> [/cfg <configuration file name>] [/overwrite] [/log <log file name>] [/quiet]',
  'secedit /configure /db <database file name> [/cfg <configuration file name>] [/overwrite] [/areas [securitypolicy | group_mgmt | user_rights | regkeys | filestore | services]] [/log <log file name>] [/quiet]',
  'secedit /export [/db <database file name>] [/mergedpolicy] /cfg <configuration file name> [/areas [securitypolicy | group_mgmt | user_rights | regkeys | filestore | services]] [/log <log file name>] [/quiet]',
  'secedit /generaterollback /db <database file name> /cfg <configuration file name> /rbk <rollback template file name> [/log <log file name>] [/quiet]',
  'secedit /import /db <database file name> /cfg <configuration file name> [/overwrite] [/areas [securitypolicy | group_mgmt | user_rights | regkeys | filestore | services]] [/log <log file name>] [/quiet]',
  'secedit /validate <configuration file name>',
].join('\n');

const AREAS = new Set(['securitypolicy', 'group_mgmt', 'user_rights', 'regkeys', 'filestore', 'services']);

function parseOptions(args: readonly string[]): Map<string, string[]> {
  const options = new Map<string, string[]>();
  let current: string[] | null = null;
  for (const arg of args) {
    const option = /^\/(\w+)(?::(.*))?$/.exec(arg);
    if (option) {
      current = option[2] === undefined ? [] : [option[2]];
      options.set(option[1].toLowerCase(), current);
    } else if (current !== null) {
      current.push(arg.replace(/^"(.*)"$/, '$1'));
    }
  }
  return options;
}

function builtinAccounts(users: WindowsUserManager): BuiltinAccountState {
  const byRid = (rid: string) => users.getAllUsers().find((user) => user.sid.endsWith(`-${rid}`));
  const administrator = byRid('500');
  const guest = byRid('501');
  return {
    administratorName: administrator?.name ?? 'Administrator',
    administratorEnabled: administrator?.enabled ?? true,
    guestName: guest?.name ?? 'Guest',
    guestEnabled: guest?.enabled ?? false,
  };
}

function areasOf(options: Map<string, string[]>): Set<string> | null {
  const requested = options.get('areas');
  if (requested === undefined) return new Set(AREAS);
  const areas = new Set(requested.map((area) => area.toLowerCase()));
  return areas.size > 0 && [...areas].every((area) => AREAS.has(area)) ? areas : null;
}

function exportTemplate(ctx: SeceditContext, options: Map<string, string[]>): string {
  const target = options.get('cfg')?.[0];
  const areas = areasOf(options);
  if (target === undefined || areas === null) return SYNTAX;
  const sections = [
    ...(areas.has('securitypolicy') ? [renderSystemAccess(ctx.policy.snapshot(), builtinAccounts(ctx.users))] : []),
    ...(areas.has('user_rights') ? [renderPrivilegeRights(ctx.rights.entries(), ctx.users)] : []),
  ];
  if (!ctx.io.writeFile(ctx.io.resolvePath(target), renderTemplate(sections))) return WIN32_MESSAGES.get(3)!;
  return options.has('quiet') ? '' : COMPLETED;
}

function applyBuiltin(users: WindowsUserManager, rid: string, name: string | undefined, enabled: boolean | undefined): void {
  const account = users.getAllUsers().find((user) => user.sid.endsWith(`-${rid}`));
  if (account === undefined) return;
  if (enabled === true) users.enableUser(account.name);
  if (enabled === false) users.disableUser(account.name);
  if (name !== undefined && name !== '' && name.toLowerCase() !== account.name.toLowerCase()) users.renameUser(account.name, name);
}

function configure(ctx: SeceditContext, options: Map<string, string[]>): string {
  if (!ctx.isAdmin) return WIN32_MESSAGES.get(5)!;
  const database = options.get('db')?.[0];
  const source = options.get('cfg')?.[0];
  const areas = areasOf(options);
  if (database === undefined || source === undefined || areas === null) return SYNTAX;
  const text = ctx.io.readFile(ctx.io.resolvePath(source));
  if (text === null) return WIN32_MESSAGES.get(2)!;
  if (areas.has('securitypolicy')) {
    const changes = systemAccessChanges(parseTemplate(text));
    ctx.policy.restore(changes.policy);
    applyBuiltin(ctx.users, '500', changes.administratorName, changes.administratorEnabled);
    applyBuiltin(ctx.users, '501', changes.guestName, changes.guestEnabled);
  }
  if (areas.has('user_rights')) {
    for (const change of privilegeRightsChanges(parseTemplate(text), ctx.users, canonicalUserRightName)) ctx.rights.assign(change.right, change.holders);
  }
  return options.has('quiet') ? '' : COMPLETED;
}

export function cmdSecedit(ctx: SeceditContext, args: readonly string[]): string {
  const verb = args[0]?.toLowerCase();
  const options = parseOptions(args.slice(1));
  if (verb === '/export') return exportTemplate(ctx, options);
  if (verb === '/configure') return configure(ctx, options);
  return SYNTAX;
}
