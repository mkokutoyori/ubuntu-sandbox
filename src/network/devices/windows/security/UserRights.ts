export interface PrivilegeDefinition {
  readonly name: string;
  readonly luid: number;
  readonly displayName: string;
  readonly enabledByDefault: boolean;
}

const privilege = (name: string, luid: number, displayName: string, enabledByDefault = false): PrivilegeDefinition =>
  ({ name, luid, displayName, enabledByDefault });

export const PRIVILEGES: readonly PrivilegeDefinition[] = [
  privilege('SeCreateTokenPrivilege', 2, 'Create a token object'),
  privilege('SeAssignPrimaryTokenPrivilege', 3, 'Replace a process level token'),
  privilege('SeLockMemoryPrivilege', 4, 'Lock pages in memory'),
  privilege('SeIncreaseQuotaPrivilege', 5, 'Adjust memory quotas for a process'),
  privilege('SeMachineAccountPrivilege', 6, 'Add workstations to domain'),
  privilege('SeTcbPrivilege', 7, 'Act as part of the operating system'),
  privilege('SeSecurityPrivilege', 8, 'Manage auditing and security log'),
  privilege('SeTakeOwnershipPrivilege', 9, 'Take ownership of files or other objects'),
  privilege('SeLoadDriverPrivilege', 10, 'Load and unload device drivers'),
  privilege('SeSystemProfilePrivilege', 11, 'Profile system performance'),
  privilege('SeSystemtimePrivilege', 12, 'Change the system time'),
  privilege('SeProfileSingleProcessPrivilege', 13, 'Profile single process'),
  privilege('SeIncreaseBasePriorityPrivilege', 14, 'Increase scheduling priority'),
  privilege('SeCreatePagefilePrivilege', 15, 'Create a pagefile'),
  privilege('SeCreatePermanentPrivilege', 16, 'Create permanent shared objects'),
  privilege('SeBackupPrivilege', 17, 'Back up files and directories'),
  privilege('SeRestorePrivilege', 18, 'Restore files and directories'),
  privilege('SeShutdownPrivilege', 19, 'Shut down the system'),
  privilege('SeDebugPrivilege', 20, 'Debug programs'),
  privilege('SeAuditPrivilege', 21, 'Generate security audits'),
  privilege('SeSystemEnvironmentPrivilege', 22, 'Modify firmware environment values'),
  privilege('SeChangeNotifyPrivilege', 23, 'Bypass traverse checking', true),
  privilege('SeRemoteShutdownPrivilege', 24, 'Force shutdown from a remote system'),
  privilege('SeUndockPrivilege', 25, 'Remove computer from docking station'),
  privilege('SeSyncAgentPrivilege', 26, 'Synchronize directory service data'),
  privilege('SeEnableDelegationPrivilege', 27, 'Enable computer and user accounts to be trusted for delegation'),
  privilege('SeManageVolumePrivilege', 28, 'Perform volume maintenance tasks'),
  privilege('SeImpersonatePrivilege', 29, 'Impersonate a client after authentication', true),
  privilege('SeCreateGlobalPrivilege', 30, 'Create global objects', true),
  privilege('SeTrustedCredManAccessPrivilege', 31, 'Access Credential Manager as a trusted caller'),
  privilege('SeRelabelPrivilege', 32, 'Modify an object label'),
  privilege('SeIncreaseWorkingSetPrivilege', 33, 'Increase a process working set'),
  privilege('SeTimeZonePrivilege', 34, 'Change the time zone'),
  privilege('SeCreateSymbolicLinkPrivilege', 35, 'Create symbolic links'),
  privilege('SeDelegateSessionUserImpersonatePrivilege', 36, 'Obtain an impersonation token'),
];

export type LogonKind = 'network' | 'interactive' | 'remote-interactive' | 'batch' | 'service';

export const LOGON_RIGHTS: Readonly<Record<LogonKind, { readonly allow: string; readonly deny: string }>> = {
  network: { allow: 'SeNetworkLogonRight', deny: 'SeDenyNetworkLogonRight' },
  interactive: { allow: 'SeInteractiveLogonRight', deny: 'SeDenyInteractiveLogonRight' },
  'remote-interactive': { allow: 'SeRemoteInteractiveLogonRight', deny: 'SeDenyRemoteInteractiveLogonRight' },
  batch: { allow: 'SeBatchLogonRight', deny: 'SeDenyBatchLogonRight' },
  service: { allow: 'SeServiceLogonRight', deny: 'SeDenyServiceLogonRight' },
};

export const UAC_FILTERED_TOKEN_PRIVILEGES: ReadonlySet<string> = new Set([
  'SeShutdownPrivilege', 'SeChangeNotifyPrivilege', 'SeUndockPrivilege', 'SeIncreaseWorkingSetPrivilege', 'SeTimeZonePrivilege',
]);

export const SPECIAL_LOGON_PRIVILEGES: readonly string[] = PRIVILEGES.map((p) => p.name).filter((name) => new Set([
  'SeTcbPrivilege', 'SeBackupPrivilege', 'SeCreateTokenPrivilege', 'SeDebugPrivilege', 'SeEnableDelegationPrivilege', 'SeAuditPrivilege',
  'SeImpersonatePrivilege', 'SeLoadDriverPrivilege', 'SeSecurityPrivilege', 'SeSystemEnvironmentPrivilege', 'SeAssignPrimaryTokenPrivilege',
  'SeRestorePrivilege', 'SeTakeOwnershipPrivilege',
]).has(name));

const SENSITIVE_PRIVILEGES: ReadonlySet<string> = new Set([
  'SeAssignPrimaryTokenPrivilege', 'SeAuditPrivilege', 'SeCreateTokenPrivilege', 'SeDebugPrivilege', 'SeImpersonatePrivilege',
  'SeLoadDriverPrivilege', 'SeSystemEnvironmentPrivilege', 'SeTcbPrivilege', 'SeEnableDelegationPrivilege',
]);

export function privilegeUseSubcategory(privilege: string): 'Sensitive Privilege Use' | 'Non Sensitive Privilege Use' {
  return SENSITIVE_PRIVILEGES.has(privilege) ? 'Sensitive Privilege Use' : 'Non Sensitive Privilege Use';
}

const PRIVILEGE_BY_NAME: ReadonlyMap<string, PrivilegeDefinition> = new Map(PRIVILEGES.map((p) => [p.name.toLowerCase(), p]));

const USER_RIGHT_NAMES: ReadonlyMap<string, string> = new Map([
  ...PRIVILEGES.map((p) => p.name),
  ...Object.values(LOGON_RIGHTS).flatMap((pair) => [pair.allow, pair.deny]),
].map((name) => [name.toLowerCase(), name]));

export function privilegeNamed(name: string): PrivilegeDefinition | undefined {
  return PRIVILEGE_BY_NAME.get(name.toLowerCase());
}

export function canonicalUserRightName(name: string): string | undefined {
  return USER_RIGHT_NAMES.get(name.toLowerCase());
}

export type WindowsEdition = 'server' | 'client';

const EVERYONE = 'S-1-1-0';
const LOCAL_SERVICE = 'S-1-5-19';
const NETWORK_SERVICE = 'S-1-5-20';
const SERVICE = 'S-1-5-6';
const ADMINISTRATORS = 'S-1-5-32-544';
const USERS = 'S-1-5-32-545';
const BACKUP_OPERATORS = 'S-1-5-32-551';
const REMOTE_DESKTOP_USERS = 'S-1-5-32-555';
const PERFORMANCE_LOG_USERS = 'S-1-5-32-559';
const WINDOW_MANAGER_GROUP = 'S-1-5-90-0';
const ALL_SERVICES = 'S-1-5-80-0';
const VIRTUAL_MACHINES = 'S-1-5-83-0';
const RESTRICTED_SERVICES = 'S-1-5-99-0';
const WDI_SERVICE_HOST = 'S-1-5-80-3139157870-2983391045-3678747466-658725712-1809340420';
const AUTHENTICATED_USERS = 'S-1-5-11';
const RESTRICTED_SERVICE_IMPERSONATION = 'S-1-5-99-216390572-1995538116-3857911515-2404958512-2623887229';

function serverDefaults(): Array<[string, string[]]> {
  return [
    ['SeNetworkLogonRight', [EVERYONE, ADMINISTRATORS, USERS, BACKUP_OPERATORS]],
    ['SeBackupPrivilege', [ADMINISTRATORS, BACKUP_OPERATORS]],
    ['SeChangeNotifyPrivilege', [EVERYONE, LOCAL_SERVICE, NETWORK_SERVICE, ADMINISTRATORS, USERS, BACKUP_OPERATORS]],
    ['SeSystemtimePrivilege', [LOCAL_SERVICE, ADMINISTRATORS]],
    ['SeCreatePagefilePrivilege', [ADMINISTRATORS]],
    ['SeDebugPrivilege', [ADMINISTRATORS]],
    ['SeRemoteShutdownPrivilege', [ADMINISTRATORS]],
    ['SeAuditPrivilege', [LOCAL_SERVICE, NETWORK_SERVICE]],
    ['SeIncreaseQuotaPrivilege', [LOCAL_SERVICE, NETWORK_SERVICE, ADMINISTRATORS]],
    ['SeIncreaseBasePriorityPrivilege', [ADMINISTRATORS]],
    ['SeLoadDriverPrivilege', [ADMINISTRATORS]],
    ['SeBatchLogonRight', [ADMINISTRATORS, BACKUP_OPERATORS, PERFORMANCE_LOG_USERS]],
    ['SeServiceLogonRight', [ALL_SERVICES]],
    ['SeInteractiveLogonRight', [ADMINISTRATORS, USERS, BACKUP_OPERATORS]],
    ['SeSecurityPrivilege', [ADMINISTRATORS]],
    ['SeSystemEnvironmentPrivilege', [ADMINISTRATORS]],
    ['SeProfileSingleProcessPrivilege', [ADMINISTRATORS]],
    ['SeSystemProfilePrivilege', [ADMINISTRATORS, WDI_SERVICE_HOST]],
    ['SeAssignPrimaryTokenPrivilege', [LOCAL_SERVICE, NETWORK_SERVICE]],
    ['SeRestorePrivilege', [ADMINISTRATORS, BACKUP_OPERATORS]],
    ['SeShutdownPrivilege', [ADMINISTRATORS, BACKUP_OPERATORS]],
    ['SeTakeOwnershipPrivilege', [ADMINISTRATORS]],
    ['SeUndockPrivilege', [ADMINISTRATORS]],
    ['SeManageVolumePrivilege', [ADMINISTRATORS]],
    ['SeRemoteInteractiveLogonRight', [ADMINISTRATORS, REMOTE_DESKTOP_USERS]],
    ['SeImpersonatePrivilege', [LOCAL_SERVICE, NETWORK_SERVICE, ADMINISTRATORS, SERVICE]],
    ['SeCreateGlobalPrivilege', [LOCAL_SERVICE, NETWORK_SERVICE, ADMINISTRATORS, SERVICE]],
    ['SeIncreaseWorkingSetPrivilege', [USERS]],
    ['SeTimeZonePrivilege', [LOCAL_SERVICE, ADMINISTRATORS]],
    ['SeCreateSymbolicLinkPrivilege', [ADMINISTRATORS]],
    ['SeDelegateSessionUserImpersonatePrivilege', [ADMINISTRATORS]],
  ];
}

function clientDefaults(guestSid: string): Array<[string, string[]]> {
  return [
    ['SeNetworkLogonRight', [EVERYONE, ADMINISTRATORS, USERS, BACKUP_OPERATORS]],
    ['SeBackupPrivilege', [ADMINISTRATORS, BACKUP_OPERATORS]],
    ['SeChangeNotifyPrivilege', [EVERYONE, LOCAL_SERVICE, NETWORK_SERVICE, ADMINISTRATORS, USERS, BACKUP_OPERATORS]],
    ['SeSystemtimePrivilege', [LOCAL_SERVICE, ADMINISTRATORS]],
    ['SeCreatePagefilePrivilege', [ADMINISTRATORS]],
    ['SeDebugPrivilege', [ADMINISTRATORS]],
    ['SeRemoteShutdownPrivilege', [ADMINISTRATORS]],
    ['SeAuditPrivilege', [LOCAL_SERVICE, NETWORK_SERVICE]],
    ['SeIncreaseQuotaPrivilege', [LOCAL_SERVICE, NETWORK_SERVICE, ADMINISTRATORS]],
    ['SeIncreaseBasePriorityPrivilege', [ADMINISTRATORS, WINDOW_MANAGER_GROUP]],
    ['SeLoadDriverPrivilege', [ADMINISTRATORS]],
    ['SeBatchLogonRight', [ADMINISTRATORS, BACKUP_OPERATORS, PERFORMANCE_LOG_USERS]],
    ['SeServiceLogonRight', [ALL_SERVICES, VIRTUAL_MACHINES, RESTRICTED_SERVICES]],
    ['SeInteractiveLogonRight', [guestSid, ADMINISTRATORS, USERS, BACKUP_OPERATORS]],
    ['SeSecurityPrivilege', [ADMINISTRATORS]],
    ['SeSystemEnvironmentPrivilege', [ADMINISTRATORS]],
    ['SeProfileSingleProcessPrivilege', [ADMINISTRATORS]],
    ['SeSystemProfilePrivilege', [ADMINISTRATORS, WDI_SERVICE_HOST]],
    ['SeAssignPrimaryTokenPrivilege', [LOCAL_SERVICE, NETWORK_SERVICE]],
    ['SeRestorePrivilege', [ADMINISTRATORS, BACKUP_OPERATORS]],
    ['SeShutdownPrivilege', [ADMINISTRATORS, USERS, BACKUP_OPERATORS]],
    ['SeTakeOwnershipPrivilege', [ADMINISTRATORS]],
    ['SeDenyInteractiveLogonRight', [guestSid]],
    ['SeUndockPrivilege', [ADMINISTRATORS, USERS]],
    ['SeManageVolumePrivilege', [ADMINISTRATORS]],
    ['SeRemoteInteractiveLogonRight', [ADMINISTRATORS, REMOTE_DESKTOP_USERS]],
    ['SeImpersonatePrivilege', [LOCAL_SERVICE, NETWORK_SERVICE, ADMINISTRATORS, SERVICE, RESTRICTED_SERVICE_IMPERSONATION]],
    ['SeCreateGlobalPrivilege', [LOCAL_SERVICE, NETWORK_SERVICE, ADMINISTRATORS, SERVICE]],
    ['SeIncreaseWorkingSetPrivilege', [USERS]],
    ['SeTimeZonePrivilege', [LOCAL_SERVICE, ADMINISTRATORS, USERS]],
    ['SeCreateSymbolicLinkPrivilege', [ADMINISTRATORS, VIRTUAL_MACHINES]],
    ['SeDelegateSessionUserImpersonatePrivilege', [ADMINISTRATORS]],
  ];
}

export class UserRightsAssignment {
  private readonly rights = new Map<string, string[]>();

  constructor(edition: WindowsEdition, guestSid: string) {
    for (const [right, holders] of edition === 'server' ? serverDefaults() : clientDefaults(guestSid)) this.rights.set(right, holders);
  }

  grantDomainControllerRights(): void {
    this.assign('SeMachineAccountPrivilege', [AUTHENTICATED_USERS]);
    this.assign('SeEnableDelegationPrivilege', [ADMINISTRATORS]);
  }

  holders(right: string): readonly string[] {
    const name = canonicalUserRightName(right) ?? right;
    return this.rights.get(name) ?? [];
  }

  assign(right: string, sids: readonly string[]): void {
    const name = canonicalUserRightName(right) ?? right;
    const unique = [...new Set(sids)];
    if (unique.length === 0) this.rights.delete(name);
    else this.rights.set(name, unique);
  }

  entries(): ReadonlyArray<readonly [string, readonly string[]]> {
    return [...this.rights.entries()];
  }

  heldBy(right: string, sids: ReadonlySet<string>): boolean {
    return this.holders(right).some((sid) => sids.has(sid));
  }

  permitsLogon(kind: LogonKind, sids: ReadonlySet<string>): boolean {
    const pair = LOGON_RIGHTS[kind];
    return this.heldBy(pair.allow, sids) && !this.heldBy(pair.deny, sids);
  }

  privilegesOf(sids: ReadonlySet<string>): PrivilegeDefinition[] {
    return PRIVILEGES.filter((p) => this.heldBy(p.name, sids));
  }
}
