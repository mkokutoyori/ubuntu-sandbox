import { WIN32_MESSAGES } from '../Win32Messages';
import type { WindowsUserManager } from '../WindowsUserManager';
import type { WindowsAccountsPolicy } from './WindowsAccountsPolicy';
import {
  appendTemplate, parseTemplate, privilegeRightsChanges, renderPrivilegeRights, renderStoredTemplate, renderSystemAccess, renderTemplate,
  systemAccessChanges, valuesNamedBy, type BuiltinAccountState, type SecurityTemplate,
} from './SecurityTemplate';
import { renderAnalysisLog, type AnalyzedConfiguration, type HoldersByRight } from './SecurityAnalysis';
import { canonicalUserRightName, type UserRightsAssignment } from './UserRights';

export interface SeceditFileIO {
  resolvePath(path: string): string;
  readFile(path: string): string | null;
  writeFile(path: string, content: string): boolean;
  appendFile(path: string, content: string): boolean;
}

export interface SeceditContext {
  readonly isAdmin: boolean;
  readonly policy: WindowsAccountsPolicy;
  readonly users: WindowsUserManager;
  readonly rights: UserRightsAssignment;
  readonly io: SeceditFileIO;
  localDateTime(): string;
}

const DEFAULT_LOG = 'C:\\Windows\\security\\logs\\scesrv.log';
const DEFAULT_LOG_AS_SHOWN = '%windir%\\security\\logs\\scesrv.log';

const completed = (options: Map<string, string[]>, log = DEFAULT_LOG_AS_SHOWN): string => (options.has('quiet') ? '' : [
  'The task has completed successfully.',
  `See log ${log} for detail info.`,
].join('\n'));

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

const SECTION_AREA: ReadonlyMap<string, string> = new Map([['system access', 'securitypolicy'], ['privilege rights', 'user_rights']]);

const DATABASE_HEADER = '\u0000\u0000\u0000\u0000\u00ef\u00cd\u00ab\u0089';

function systemConfiguration(ctx: SeceditContext): string {
  return renderTemplate([
    renderSystemAccess(ctx.policy.snapshot(), builtinAccounts(ctx.users)),
    renderPrivilegeRights(ctx.rights.entries(), ctx.users),
  ]);
}

function withinAreas(template: SecurityTemplate, areas: ReadonlySet<string>): SecurityTemplate {
  return new Map([...template].filter(([section]) => areas.has(SECTION_AREA.get(section) ?? '')));
}

function storedConfiguration(ctx: SeceditContext, database: string): SecurityTemplate | null {
  const content = ctx.io.readFile(ctx.io.resolvePath(database));
  return content === null || !content.startsWith(DATABASE_HEADER) ? null : parseTemplate(content.slice(DATABASE_HEADER.length));
}

function importedConfiguration(ctx: SeceditContext, options: Map<string, string[]>): SecurityTemplate | string {
  const database = options.get('db')?.[0];
  if (database === undefined) return SYNTAX;
  const source = options.get('cfg')?.[0];
  const stored = storedConfiguration(ctx, database);
  if (source === undefined) return stored ?? WIN32_MESSAGES.get(2)!;
  const text = ctx.io.readFile(ctx.io.resolvePath(source));
  if (text === null) return WIN32_MESSAGES.get(2)!;
  const added = parseTemplate(text);
  const configuration = stored === null || options.has('overwrite') ? added : appendTemplate(stored, added);
  if (!ctx.io.writeFile(ctx.io.resolvePath(database), DATABASE_HEADER + renderStoredTemplate(configuration))) return WIN32_MESSAGES.get(3)!;
  return configuration;
}

function exportTemplate(ctx: SeceditContext, options: Map<string, string[]>): string {
  const target = options.get('cfg')?.[0];
  const areas = areasOf(options);
  if (target === undefined || areas === null) return SYNTAX;
  const database = options.get('db')?.[0];
  let text: string;
  if (database === undefined) {
    const sections = [
      ...(areas.has('securitypolicy') ? [renderSystemAccess(ctx.policy.snapshot(), builtinAccounts(ctx.users))] : []),
      ...(areas.has('user_rights') ? [renderPrivilegeRights(ctx.rights.entries(), ctx.users)] : []),
    ];
    text = renderTemplate(sections);
  } else {
    const stored = storedConfiguration(ctx, database);
    if (stored === null) return WIN32_MESSAGES.get(2)!;
    text = renderStoredTemplate(withinAreas(stored, areas));
  }
  if (!ctx.io.writeFile(ctx.io.resolvePath(target), text)) return WIN32_MESSAGES.get(3)!;
  return completed(options);
}

function generateRollback(ctx: SeceditContext, options: Map<string, string[]>): string {
  if (!ctx.isAdmin) return WIN32_MESSAGES.get(5)!;
  const source = options.get('cfg')?.[0];
  const target = options.get('rbk')?.[0];
  if (options.get('db')?.[0] === undefined || source === undefined || target === undefined) return SYNTAX;
  const text = ctx.io.readFile(ctx.io.resolvePath(source));
  if (text === null) return WIN32_MESSAGES.get(2)!;
  const rollback = valuesNamedBy(withinAreas(parseTemplate(text), AREAS), parseTemplate(systemConfiguration(ctx)));
  if (!ctx.io.writeFile(ctx.io.resolvePath(target), renderStoredTemplate(rollback))) return WIN32_MESSAGES.get(3)!;
  return completed(options);
}

function importTemplate(ctx: SeceditContext, options: Map<string, string[]>): string {
  if (!ctx.isAdmin) return WIN32_MESSAGES.get(5)!;
  if (areasOf(options) === null || options.get('cfg')?.[0] === undefined) return SYNTAX;
  const configuration = importedConfiguration(ctx, options);
  return typeof configuration === 'string' ? configuration : completed(options);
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
  const areas = areasOf(options);
  if (areas === null) return SYNTAX;
  const configuration = importedConfiguration(ctx, options);
  if (typeof configuration === 'string') return configuration;
  const applied = withinAreas(configuration, areas);
  const changes = systemAccessChanges(applied);
  ctx.policy.restore(changes.policy);
  applyBuiltin(ctx.users, '500', changes.administratorName, changes.administratorEnabled);
  applyBuiltin(ctx.users, '501', changes.guestName, changes.guestEnabled);
  for (const change of privilegeRightsChanges(applied, ctx.users, canonicalUserRightName)) ctx.rights.assign(change.right, change.holders);
  return completed(options);
}

const holdersByRight = (entries: ReadonlyArray<readonly [string, readonly string[]]>): HoldersByRight => new Map(
  entries.map(([right, holders]) => [right, new Set(holders)]),
);

function systemState(ctx: SeceditContext): AnalyzedConfiguration {
  return { settings: parseTemplate(systemConfiguration(ctx)), rights: holdersByRight(ctx.rights.entries()) };
}

function analyze(ctx: SeceditContext, options: Map<string, string[]>): string {
  if (!ctx.isAdmin) return WIN32_MESSAGES.get(5)!;
  if (options.has('overwrite') && options.get('cfg')?.[0] === undefined) return SYNTAX;
  const configuration = importedConfiguration(ctx, options);
  if (typeof configuration === 'string') return configuration;
  const requestedLog = options.get('log')?.[0];
  const log = requestedLog === undefined ? DEFAULT_LOG : ctx.io.resolvePath(requestedLog);
  const changes = privilegeRightsChanges(configuration, ctx.users, canonicalUserRightName);
  const stored = { settings: configuration, rights: holdersByRight(changes.map(({ right, holders }) => [right, holders])) };
  if (!ctx.io.appendFile(log, renderAnalysisLog(ctx.localDateTime(), stored, systemState(ctx)))) return WIN32_MESSAGES.get(3)!;
  return completed(options, requestedLog === undefined ? undefined : log);
}

export function cmdSecedit(ctx: SeceditContext, args: readonly string[]): string {
  const verb = args[0]?.toLowerCase();
  const options = parseOptions(args.slice(1));
  if (verb === '/export') return exportTemplate(ctx, options);
  if (verb === '/configure') return configure(ctx, options);
  if (verb === '/import') return importTemplate(ctx, options);
  if (verb === '/analyze') return analyze(ctx, options);
  if (verb === '/generaterollback') return generateRollback(ctx, options);
  return SYNTAX;
}
