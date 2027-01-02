import type { SecurityTemplate } from './SecurityTemplate';

const SYSTEM_ACCESS = 'system access';
const PRIVILEGE_RIGHTS = 'privilege rights';
const EVENT_AUDIT = 'event audit';
const EVENT_LOGS = ['system log', 'security log', 'application log'] as const;

const ANALYZED_RIGHTS = [
  'SeNetworkLogonRight', 'SeTcbPrivilege', 'SeMachineAccountPrivilege', 'SeBackupPrivilege', 'SeChangeNotifyPrivilege',
  'SeSystemtimePrivilege', 'SeCreatePagefilePrivilege', 'SeCreateTokenPrivilege', 'SeCreatePermanentPrivilege', 'SeDebugPrivilege',
  'SeRemoteShutdownPrivilege', 'SeAuditPrivilege', 'SeIncreaseQuotaPrivilege', 'SeIncreaseBasePriorityPrivilege',
  'SeLoadDriverPrivilege', 'SeLockMemoryPrivilege', 'SeBatchLogonRight', 'SeServiceLogonRight', 'SeInteractiveLogonRight',
  'SeSecurityPrivilege', 'SeSystemEnvironmentPrivilege', 'SeProfileSingleProcessPrivilege', 'SeSystemProfilePrivilege',
  'SeAssignPrimaryTokenPrivilege', 'SeRestorePrivilege', 'SeShutdownPrivilege', 'SeTakeOwnershipPrivilege',
  'SeDenyNetworkLogonRight', 'SeDenyBatchLogonRight', 'SeDenyServiceLogonRight', 'SeDenyInteractiveLogonRight', 'SeUndockPrivilege',
  'SeSyncAgentPrivilege', 'SeEnableDelegationPrivilege', 'SeManageVolumePrivilege', 'SeRemoteInteractiveLogonRight',
  'SeDenyRemoteInteractiveLogonRight', 'SeImpersonatePrivilege', 'SeCreateGlobalPrivilege', 'SeTrustedCredManAccessPrivilege',
  'SeRelabelPrivilege', 'SeIncreaseWorkingSetPrivilege', 'SeTimeZonePrivilege', 'SeCreateSymbolicLinkPrivilege',
] as const;

const SYSTEM_ACCESS_STEPS: ReadonlyArray<readonly [readonly string[], string]> = [
  [['MinimumPasswordLength', 'PasswordHistorySize', 'MaximumPasswordAge', 'MinimumPasswordAge', 'PasswordComplexity',
    'RequireLogonToChangePassword', 'ClearTextPassword'], 'Analyze password information.'],
  [['LockoutBadCount'], 'Analyze account lockout information.'],
  [['ForceLogOffWhenHourExpire'], 'Analyze account force logoff information.'],
  [['NewAdministratorName', 'NewGuestName', 'LSAAnonymousNameLookup'], 'Analyze LSA anonymous lookup setting.'],
  [['EnableAdminAccount', 'EnableGuestAccount'], 'Analyze other policy settings.'],
  [['ResetLockoutCount', 'LockoutDuration'], 'System Access analysis completed successfully.'],
];

const EVENT_LOG_SETTINGS = ['MaximumLogSize', 'AuditLogRetentionPeriod', 'RestrictGuestAccess'] as const;
const EVENT_AUDIT_SETTINGS = [
  'AuditSystemEvents', 'AuditLogonEvents', 'AuditObjectAccess', 'AuditPrivilegeUse', 'AuditProcessTracking', 'AuditPolicyChange',
  'AuditAccountManage', 'AuditDSAccess', 'AuditAccountLogon',
] as const;

const notConfigured = (setting: string): string => `Not Configured - ${setting}.`;
const mismatch = (setting: string): string => `Mismatch       - ${setting}.`;
const notAvailable = (setting: string): string => `Not Available  - ${setting}.`;
const step = (text: string): string => `\t${text}`;
const heading = (text: string): string => `----${text}`;

const settingIn = (template: SecurityTemplate, section: string, name: string): string | undefined => template.get(section)?.get(name.toLowerCase());

const canonicalValue = (value: string): string => value.trim().replace(/^"(.*)"$/, '$1').toLowerCase();

const undefinedSettings = (stored: SecurityTemplate, section: string, names: readonly string[]): string[] => names
  .filter((name) => settingIn(stored, section, name) === undefined).map(notConfigured);

function comparedSetting(stored: SecurityTemplate, current: SecurityTemplate, name: string): string[] {
  const wanted = settingIn(stored, SYSTEM_ACCESS, name);
  if (wanted === undefined) return [notConfigured(name)];
  const present = settingIn(current, SYSTEM_ACCESS, name);
  if (present === undefined) return [notAvailable(name)];
  return canonicalValue(wanted) === canonicalValue(present) ? [] : [mismatch(name)];
}

export type HoldersByRight = ReadonlyMap<string, ReadonlySet<string>>;

const sameHolders = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => a.size === b.size && [...a].every((sid) => b.has(sid));

function rightsAnalysis(stored: SecurityTemplate, wanted: HoldersByRight, current: HoldersByRight): string[] {
  return ANALYZED_RIGHTS.flatMap((right) => {
    const lines = [step(`Analyze ${right}.`)];
    if (settingIn(stored, PRIVILEGE_RIGHTS, right) === undefined) return [...lines, notConfigured(right)];
    return sameHolders(wanted.get(right) ?? new Set(), current.get(right) ?? new Set()) ? lines : [...lines, mismatch(right)];
  });
}

export interface AnalyzedConfiguration {
  readonly settings: SecurityTemplate;
  readonly rights: HoldersByRight;
}

export function renderAnalysisLog(startedAt: string, stored: AnalyzedConfiguration, system: AnalyzedConfiguration): string {
  return [
    '-------------------------------------------',
    startedAt,
    heading('Analysis engine was initialized successfully.----'),
    heading('Reading Configuration Info...'),
    heading('Analyze User Rights...'),
    ...rightsAnalysis(stored.settings, stored.rights, system.rights),
    step('User Rights analysis completed successfully.'),
    heading('Reading Configuration Info...'),
    heading('Analyze Security Policy...'),
    ...SYSTEM_ACCESS_STEPS.flatMap(([names, done]) => [
      ...names.flatMap((name) => comparedSetting(stored.settings, system.settings, name)), step(done),
    ]),
    ...EVENT_LOGS.flatMap((log) => undefinedSettings(stored.settings, log, EVENT_LOG_SETTINGS)),
    step('Analyze log settings.'),
    ...undefinedSettings(stored.settings, EVENT_AUDIT, EVENT_AUDIT_SETTINGS),
    step('Analyze event audit settings.'),
    step('Audit/Log analysis completed successfully.'),
    heading('Analyze available attachment engines...'),
    step('Attachment engines analysis completed successfully.'),
    heading('Un-initialize analysis engine...'),
    '',
  ].join('\r\n');
}
