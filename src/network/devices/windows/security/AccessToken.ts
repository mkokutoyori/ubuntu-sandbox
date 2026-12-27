import { PRIVILEGES, UAC_FILTERED_TOKEN_PRIVILEGES, type PrivilegeDefinition, type UserRightsAssignment } from './UserRights';

export type TokenLogon = 'interactive' | 'remote-interactive' | 'network' | 'batch' | 'service';

export type TokenGroupType = 'Well-known group' | 'Alias' | 'Group' | 'Label' | 'User';

export interface TokenGroup {
  readonly sid: string;
  readonly name: string;
  readonly type: TokenGroupType;
  readonly attributes: string;
  readonly denyOnly: boolean;
}

export interface TokenPrivilege {
  readonly definition: PrivilegeDefinition;
  readonly enabled: boolean;
}

export interface AccessToken {
  readonly userSid: string;
  readonly label: TokenGroup;
  readonly groups: readonly TokenGroup[];
  readonly privileges: readonly TokenPrivilege[];
  readonly elevated: boolean;
  readonly enabledSids: ReadonlySet<string>;
  readonly denyOnlySids: ReadonlySet<string>;
}

export interface TokenAlias {
  readonly sid: string;
  readonly name: string;
}

export interface TokenDomainGroup extends TokenAlias {
  readonly domainLocal: boolean;
}

export function isBuiltinAlias(sid: string): boolean {
  return sid.startsWith(BUILTIN_DOMAIN_PREFIX);
}

export function isBuiltinAdministrator(sid: string): boolean {
  return sid.startsWith('S-1-5-21-') && ridOf(sid) === BUILTIN_ADMINISTRATOR_RID;
}

export interface LocalLogonTokenInput {
  readonly userSid: string;
  readonly aliases: readonly TokenAlias[];
  readonly logon: TokenLogon;
  readonly filtered: boolean;
  readonly rights: UserRightsAssignment;
  readonly localAccount?: boolean;
  readonly domainGroups?: readonly TokenDomainGroup[];
}

export const EVERYONE_SID = 'S-1-1-0';
export const NETWORK_SID = 'S-1-5-2';
export const INTERACTIVE_SID = 'S-1-5-4';
export const BATCH_SID = 'S-1-5-3';
export const SERVICE_SID = 'S-1-5-6';
export const REMOTE_INTERACTIVE_LOGON_SID = 'S-1-5-14';
export const AUTHENTICATED_USERS_SID = 'S-1-5-11';
export const LOCAL_ACCOUNT_SID = 'S-1-5-113';
export const LOCAL_ADMINISTRATOR_ACCOUNT_SID = 'S-1-5-114';
export const ADMINISTRATORS_SID = 'S-1-5-32-544';
export const USERS_SID = 'S-1-5-32-545';
const BUILTIN_ADMINISTRATOR_RID = 500;
const BUILTIN_DOMAIN_PREFIX = 'S-1-5-32-';

const ENABLED = 'Mandatory group, Enabled by default, Enabled group';
const DENY_ONLY = 'Group used for deny only';

const HIGH_LABEL = { sid: 'S-1-16-12288', name: 'Mandatory Label\\High Mandatory Level' };
const MEDIUM_LABEL = { sid: 'S-1-16-8192', name: 'Mandatory Label\\Medium Mandatory Level' };

const wellKnown = (sid: string, name: string): TokenGroup => ({ sid, name, type: 'Well-known group', attributes: ENABLED, denyOnly: false });

export function ridOf(sid: string): number {
  return Number.parseInt(sid.slice(sid.lastIndexOf('-') + 1), 10);
}

function aliasOrder(a: TokenAlias, b: TokenAlias): number {
  const builtinA = a.sid.startsWith(BUILTIN_DOMAIN_PREFIX);
  const builtinB = b.sid.startsWith(BUILTIN_DOMAIN_PREFIX);
  if (builtinA !== builtinB) return builtinA ? -1 : 1;
  return ridOf(a.sid) - ridOf(b.sid);
}

function aliasGroup(alias: TokenAlias, filtered: boolean): TokenGroup {
  const administrators = alias.sid === ADMINISTRATORS_SID;
  if (administrators && filtered) return { ...alias, type: 'Alias', attributes: DENY_ONLY, denyOnly: true };
  return { ...alias, type: 'Alias', attributes: administrators ? `${ENABLED}, Group owner` : ENABLED, denyOnly: false };
}

export function buildLogonToken(input: LocalLogonTokenInput): AccessToken {
  const local = input.localAccount !== false;
  const administrator = input.aliases.some((alias) => alias.sid === ADMINISTRATORS_SID);
  const filtered = administrator && input.filtered;
  const groups: TokenGroup[] = [wellKnown(EVERYONE_SID, 'Everyone')];
  if (administrator && local) {
    groups.push(filtered
      ? { sid: LOCAL_ADMINISTRATOR_ACCOUNT_SID, name: 'NT AUTHORITY\\Local account and member of Administrators group', type: 'Well-known group', attributes: DENY_ONLY, denyOnly: true }
      : wellKnown(LOCAL_ADMINISTRATOR_ACCOUNT_SID, 'NT AUTHORITY\\Local account and member of Administrators group'));
  }
  const aliases = input.aliases.some((alias) => alias.sid === USERS_SID) ? input.aliases : [...input.aliases, { sid: USERS_SID, name: 'BUILTIN\\Users' }];
  groups.push(...[...aliases].sort(aliasOrder).map((alias) => aliasGroup(alias, filtered)));
  if (input.logon === 'interactive') {
    groups.push(wellKnown(INTERACTIVE_SID, 'NT AUTHORITY\\INTERACTIVE'), wellKnown('S-1-2-1', 'CONSOLE LOGON'));
  } else if (input.logon === 'remote-interactive') {
    groups.push(wellKnown(REMOTE_INTERACTIVE_LOGON_SID, 'NT AUTHORITY\\REMOTE INTERACTIVE LOGON'), wellKnown(INTERACTIVE_SID, 'NT AUTHORITY\\INTERACTIVE'));
  } else if (input.logon === 'batch') {
    groups.push(wellKnown(BATCH_SID, 'NT AUTHORITY\\BATCH'), wellKnown('S-1-2-1', 'CONSOLE LOGON'));
  } else if (input.logon === 'service') {
    groups.push(wellKnown(SERVICE_SID, 'NT AUTHORITY\\SERVICE'), wellKnown('S-1-2-1', 'CONSOLE LOGON'));
  } else {
    groups.push(wellKnown(NETWORK_SID, 'NT AUTHORITY\\NETWORK'));
  }
  groups.push(
    wellKnown(AUTHENTICATED_USERS_SID, 'NT AUTHORITY\\Authenticated Users'),
    wellKnown('S-1-5-15', 'NT AUTHORITY\\This Organization'),
  );
  if (local) groups.push(wellKnown(LOCAL_ACCOUNT_SID, 'NT AUTHORITY\\Local account'));
  if (input.logon !== 'network') groups.push(wellKnown('S-1-2-0', 'LOCAL'));
  groups.push(...(input.domainGroups ?? []).map((group): TokenGroup => (group.domainLocal
    ? { sid: group.sid, name: group.name, type: 'Alias', attributes: `${ENABLED}, Local Group`, denyOnly: false }
    : { sid: group.sid, name: group.name, type: 'Group', attributes: ENABLED, denyOnly: false })));
  if (local) groups.push(wellKnown('S-1-5-64-10', 'NT AUTHORITY\\NTLM Authentication'));

  const allSids = new Set([input.userSid, ...groups.map((group) => group.sid)]);
  const held = input.rights.privilegesOf(allSids).filter((p) => !filtered || UAC_FILTERED_TOKEN_PRIVILEGES.has(p.name));
  const elevated = administrator && !filtered;
  const label = elevated ? HIGH_LABEL : MEDIUM_LABEL;
  return {
    userSid: input.userSid,
    label: { ...label, type: 'Label', attributes: '', denyOnly: false },
    groups,
    privileges: PRIVILEGES.filter((p) => held.includes(p)).map((definition) => ({ definition, enabled: definition.enabledByDefault })),
    elevated,
    enabledSids: new Set([input.userSid, ...groups.filter((g) => !g.denyOnly).map((g) => g.sid)]),
    denyOnlySids: new Set(groups.filter((g) => g.denyOnly).map((g) => g.sid)),
  };
}
