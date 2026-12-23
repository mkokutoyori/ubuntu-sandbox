import { parseRegistryAddress, type RegistryAddress, type RegistryValueType } from '../PSRegistryProvider';
import { readRegistryValue, type RegistryValueReader } from '../registryValue';

export const DEFENDER_KEY = 'HKLM\\SOFTWARE\\Microsoft\\Windows Defender';
const DEFENDER_POLICY_KEY = 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows Defender';

const DAYS = ['Everyday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Never'];
export const THREAT_ACTIONS: Readonly<Record<string, number>> = {
  Clean: 1, Quarantine: 2, Remove: 3, Allow: 6, UserDefined: 8, NoAction: 9, Block: 10, None: 11,
};

type Choices = Readonly<Record<string, number>>;
const numbered = (names: readonly string[], from = 0): Choices => Object.fromEntries(names.map((name, index) => [name, index + from]));

type SettingKind =
  | { readonly kind: 'boolean' | 'number' | 'text' | 'time' }
  | { readonly kind: 'choice'; readonly choices: Choices }
  | { readonly kind: 'list'; readonly key: string };

export type DefenderValue = boolean | number | string | readonly string[] | null;

export interface DefenderSetting {
  readonly name: string;
  readonly type: SettingKind;
  readonly factory: DefenderValue;
  readonly key: string;
  readonly value: string;
  readonly tamperProtected: boolean;
}

const FLAG: SettingKind = { kind: 'boolean' };
const COUNT: SettingKind = { kind: 'number' };
const TEXT: SettingKind = { kind: 'text' };
const TIME: SettingKind = { kind: 'time' };
const DAY: SettingKind = { kind: 'choice', choices: numbered(DAYS) };
const ACTION: SettingKind = { kind: 'choice', choices: THREAT_ACTIONS };
const list = (key: string): SettingKind => ({ kind: 'list', key });

const SCAN = 'Scan';
const REAL_TIME = 'Real-Time Protection';
const SIGNATURES = 'Signature Updates';
const REPORTING = 'Reporting';
const DEFAULT_ACTIONS = 'Threats\\ThreatSeverityDefaultAction';
const GUARD = 'Windows Defender Exploit Guard';

const ROWS: ReadonlyArray<readonly [name: string, type: SettingKind, factory: DefenderValue, key: string, value?: string]> = [
  ['AllowNetworkProtectionOnWinServer', FLAG, false, `${GUARD}\\Network Protection`],
  ['AttackSurfaceReductionOnlyExclusions', list(`${GUARD}\\ASR\\ASROnlyExclusions`), null, ''],
  ['CheckForSignaturesBeforeRunningScan', FLAG, false, SCAN],
  ['CloudBlockLevel', COUNT, 1, 'MpEngine', 'MpCloudBlockLevel'],
  ['CloudExtendedTimeout', COUNT, 1, 'MpEngine', 'MpBafsExtendedTimeout'],
  ['ControlledFolderAccessAllowedApplications', list(`${GUARD}\\Controlled Folder Access\\AllowedApplications`), null, ''],
  ['ControlledFolderAccessProtectedFolders', list(`${GUARD}\\Controlled Folder Access\\ProtectedFolders`), null, ''],
  ['DisableArchiveScanning', FLAG, false, SCAN],
  ['DisableAutoExclusions', FLAG, false, 'Exclusions'],
  ['DisableBehaviorMonitoring', FLAG, false, REAL_TIME],
  ['DisableBlockAtFirstSeen', FLAG, false, 'Spynet'],
  ['DisableCatchupFullScan', FLAG, true, SCAN],
  ['DisableCatchupQuickScan', FLAG, true, SCAN],
  ['DisableDatagramProcessing', FLAG, false, 'NIS'],
  ['DisableEmailScanning', FLAG, true, SCAN],
  ['DisableIOAVProtection', FLAG, false, REAL_TIME],
  ['DisablePrivacyMode', FLAG, false, 'UX Configuration'],
  ['DisableRealtimeMonitoring', FLAG, false, REAL_TIME],
  ['DisableRemovableDriveScanning', FLAG, true, SCAN],
  ['DisableRestorePoint', FLAG, true, SCAN],
  ['DisableScanningMappedNetworkDrivesForFullScan', FLAG, true, SCAN],
  ['DisableScanningNetworkFiles', FLAG, false, SCAN],
  ['DisableScriptScanning', FLAG, false, REAL_TIME],
  ['EnableControlledFolderAccess', { kind: 'choice', choices: numbered(['Disabled', 'Enabled', 'AuditMode']) }, 0, `${GUARD}\\Controlled Folder Access`],
  ['EnableFileHashComputation', FLAG, false, 'MpEngine'],
  ['EnableLowCpuPriority', FLAG, false, SCAN, 'LowCpuPriority'],
  ['EnableNetworkProtection', { kind: 'choice', choices: numbered(['Disabled', 'Enabled', 'AuditMode']) }, 0, `${GUARD}\\Network Protection`],
  ['ExclusionExtension', list('Exclusions\\Extensions'), null, ''],
  ['ExclusionIpAddress', list('Exclusions\\IpAddresses'), null, ''],
  ['ExclusionPath', list('Exclusions\\Paths'), null, ''],
  ['ExclusionProcess', list('Exclusions\\Processes'), null, ''],
  ['HighThreatDefaultAction', ACTION, 0, DEFAULT_ACTIONS, '4'],
  ['LowThreatDefaultAction', ACTION, 0, DEFAULT_ACTIONS, '1'],
  ['MAPSReporting', { kind: 'choice', choices: numbered(['Disabled', 'Basic', 'Advanced']) }, 2, 'Spynet', 'SpynetReporting'],
  ['MeteredConnectionUpdates', FLAG, false, SIGNATURES],
  ['ModerateThreatDefaultAction', ACTION, 0, DEFAULT_ACTIONS, '2'],
  ['PUAProtection', { kind: 'choice', choices: numbered(['Disabled', 'Enabled', 'AuditMode']) }, 1, ''],
  ['QuarantinePurgeItemsAfterDelay', COUNT, 90, 'Quarantine', 'PurgeItemsAfterDelay'],
  ['RandomizeScheduleTaskTimes', FLAG, true, ''],
  ['RealTimeScanDirection', { kind: 'choice', choices: numbered(['Both', 'Incoming', 'Outcoming']) }, 0, REAL_TIME],
  ['RemediationScheduleDay', DAY, 0, 'Remediation', 'Scan_ScheduleDay'],
  ['RemediationScheduleTime', TIME, 120, 'Remediation', 'Scan_ScheduleTime'],
  ['ReportingAdditionalActionTimeOut', COUNT, 10080, REPORTING, 'AdditionalActionTimeout'],
  ['ReportingCriticalFailureTimeOut', COUNT, 10080, REPORTING, 'CriticalFailureTimeout'],
  ['ReportingNonCriticalTimeOut', COUNT, 1440, REPORTING, 'NonCriticalTimeout'],
  ['ScanAvgCPULoadFactor', COUNT, 50, SCAN, 'AvgCPULoadFactor'],
  ['ScanOnlyIfIdleEnabled', FLAG, true, SCAN, 'ScanOnlyIfIdle'],
  ['ScanParameters', { kind: 'choice', choices: numbered(['QuickScan', 'FullScan'], 1) }, 1, SCAN],
  ['ScanPurgeItemsAfterDelay', COUNT, 15, SCAN, 'PurgeItemsAfterDelay'],
  ['ScanScheduleDay', DAY, 0, SCAN, 'ScheduleDay'],
  ['ScanScheduleQuickScanTime', TIME, 0, SCAN, 'ScheduleQuickScanTime'],
  ['ScanScheduleTime', TIME, 120, SCAN, 'ScheduleTime'],
  ['SevereThreatDefaultAction', ACTION, 0, DEFAULT_ACTIONS, '5'],
  ['SharedSignaturesPath', TEXT, null, SIGNATURES],
  ['SignatureAuGracePeriod', COUNT, 0, SIGNATURES],
  ['SignatureBlobFileSharesSources', TEXT, null, SIGNATURES],
  ['SignatureBlobUpdateInterval', COUNT, 60, SIGNATURES],
  ['SignatureDefinitionUpdateFileSharesSources', TEXT, null, SIGNATURES, 'DefinitionUpdateFileSharesSources'],
  ['SignatureDisableUpdateOnStartupWithoutEngine', FLAG, false, SIGNATURES, 'DisableUpdateOnStartupWithoutEngine'],
  ['SignatureFallbackOrder', TEXT, 'MicrosoftUpdateServer|MMPC', SIGNATURES, 'FallbackOrder'],
  ['SignatureFirstAuGracePeriod', COUNT, 120, SIGNATURES],
  ['SignatureScheduleDay', DAY, 8, SIGNATURES, 'ScheduleDay'],
  ['SignatureScheduleTime', TIME, 105, SIGNATURES, 'ScheduleTime'],
  ['SignatureUpdateCatchupInterval', COUNT, 1, SIGNATURES],
  ['SignatureUpdateInterval', COUNT, 0, SIGNATURES],
  ['SubmitSamplesConsent', { kind: 'choice', choices: numbered(['AlwaysPrompt', 'SendSafeSamples', 'NeverSend', 'SendAllSamples']) }, 1, 'Spynet'],
  ['UILockdown', FLAG, false, 'UX Configuration'],
  ['UnknownThreatDefaultAction', ACTION, 0, DEFAULT_ACTIONS, '0'],
];

const TAMPER_PROTECTED = new Set([
  'DisableRealtimeMonitoring', 'DisableBehaviorMonitoring', 'DisableIOAVProtection', 'DisableArchiveScanning', 'MAPSReporting',
  'HighThreatDefaultAction', 'LowThreatDefaultAction', 'ModerateThreatDefaultAction', 'SevereThreatDefaultAction', 'UnknownThreatDefaultAction',
  'ExclusionPath', 'ExclusionExtension', 'ExclusionProcess',
]);

export const DEFENDER_SETTINGS: readonly DefenderSetting[] = ROWS.map(([name, type, factory, key, value]) => ({
  name, type, factory, key, value: value ?? name, tamperProtected: TAMPER_PROTECTED.has(name),
}));

export function defenderSetting(name: string): DefenderSetting {
  const found = DEFENDER_SETTINGS.find((setting) => setting.name.toLowerCase() === name.toLowerCase());
  if (found === undefined) throw new Error(`Unknown Defender setting ${name}`);
  return found;
}

const keyUnder = (root: string, key: string): string => (key === '' ? root : `${root}\\${key}`);
const settingKey = (setting: DefenderSetting): string => keyUnder(DEFENDER_KEY, setting.type.kind === 'list' ? setting.type.key : setting.key);

export interface DefenderRegistry extends RegistryValueReader {
  setValue(address: RegistryAddress, name: string, type: RegistryValueType, value: string | number): boolean;
  deleteValue(address: RegistryAddress, name: string): boolean;
}

export interface SettingChange { readonly before: string; readonly after: string }

export class DefenderPreferences {
  constructor(private readonly registry: DefenderRegistry) {}

  read(name: string): DefenderValue {
    const setting = defenderSetting(name);
    if (setting.type.kind === 'list') return this.entries(setting);
    const stored = readRegistryValue(this.registry, keyUnder(DEFENDER_POLICY_KEY, setting.key), setting.value)
      ?? readRegistryValue(this.registry, settingKey(setting), setting.value);
    if (stored === undefined) return setting.factory;
    if (setting.type.kind === 'boolean') return Number(stored) !== 0;
    return setting.type.kind === 'text' ? String(stored) : Number(stored);
  }

  flag(name: string): boolean { return this.read(name) === true; }
  number(name: string): number { return Number(this.read(name) ?? 0); }
  list(name: string): readonly string[] { return (this.read(name) as readonly string[] | null) ?? []; }

  private entries(setting: DefenderSetting): readonly string[] | null {
    const own = [DEFENDER_POLICY_KEY, DEFENDER_KEY].flatMap((root) =>
      Object.keys(this.registry.getItemPropertyValues(keyUnder(root, (setting.type as { key: string }).key)) ?? {}));
    return own.length === 0 ? null : [...new Set(own)];
  }

  write(name: string, value: DefenderValue): SettingChange[] {
    const setting = defenderSetting(name);
    if (setting.type.kind === 'list') return this.replaceEntries(setting, (value as readonly string[] | null) ?? []);
    const address = parseRegistryAddress(settingKey(setting))!;
    const label = `${settingKey(setting)}\\${setting.value}`;
    const previous = this.read(name);
    if (previous === value) return [];
    const stored = typeof value === 'boolean' ? Number(value) : value as number | string;
    this.registry.setValue(address, setting.value, setting.type.kind === 'text' ? 'String' : 'DWord', stored);
    return [{ before: renderSetting(label, previous), after: renderSetting(label, value) }];
  }

  add(name: string, values: readonly string[]): SettingChange[] {
    const setting = defenderSetting(name);
    const known = new Set((this.entries(setting) ?? []).map((entry) => entry.toLowerCase()));
    return values.filter((entry) => !known.has(entry.toLowerCase())).map((entry) => {
      this.registry.setValue(parseRegistryAddress(settingKey(setting))!, entry, 'DWord', 0);
      return { before: '', after: renderSetting(`${settingKey(setting)}\\${entry}`, 0) };
    });
  }

  remove(name: string, values: readonly string[]): SettingChange[] {
    const setting = defenderSetting(name);
    const known = this.entries(setting) ?? [];
    return values.flatMap((entry) => {
      const held = known.find((candidate) => candidate.toLowerCase() === entry.toLowerCase());
      if (held === undefined || !this.registry.deleteValue(parseRegistryAddress(settingKey(setting))!, held)) return [];
      return [{ before: renderSetting(`${settingKey(setting)}\\${held}`, 0), after: '' }];
    });
  }

  reset(name: string): SettingChange[] {
    const setting = defenderSetting(name);
    const previous = this.read(name);
    const label = `${settingKey(setting)}\\${setting.value}`;
    if (!this.registry.deleteValue(parseRegistryAddress(settingKey(setting))!, setting.value)) return [];
    return [{ before: renderSetting(label, previous), after: renderSetting(label, setting.factory) }];
  }

  private replaceEntries(setting: DefenderSetting, wanted: readonly string[]): SettingChange[] {
    const kept = new Set(wanted.map((entry) => entry.toLowerCase()));
    const dropped = (this.entries(setting) ?? []).filter((entry) => !kept.has(entry.toLowerCase()));
    return [...this.remove(setting.name, dropped), ...this.add(setting.name, wanted)];
  }

}

function renderSetting(label: string, value: DefenderValue): string {
  if (typeof value === 'string' || value === null) return `${label} = ${value ?? ''}`;
  return `${label} = 0x${Number(value).toString(16)}`;
}

export function describeSetting(setting: DefenderSetting, requested: DefenderValue): string {
  if (Array.isArray(requested)) return requested.map((entry) => renderSetting(`${settingKey(setting)}\\${entry}`, 0)).join('; ');
  return renderSetting(`${settingKey(setting)}\\${setting.value}`, requested);
}

export function parseDefenderValue(setting: DefenderSetting, given: unknown): DefenderValue | undefined {
  const text = String(given ?? '').trim();
  switch (setting.type.kind) {
    case 'boolean': {
      if (typeof given === 'boolean') return given;
      return /^(1|true)$/i.test(text) ? true : /^(0|false)$/i.test(text) ? false : undefined;
    }
    case 'number': return /^\d+$/.test(text) ? Number(text) : undefined;
    case 'text': return text;
    case 'time': return parseMinutes(given, text);
    case 'choice': {
      const { choices } = setting.type;
      const named = Object.entries(choices).find(([name]) => name.toLowerCase() === text.toLowerCase());
      if (named !== undefined) return named[1];
      return /^\d+$/.test(text) && Object.values(choices).includes(Number(text)) ? Number(text) : undefined;
    }
    default: return (Array.isArray(given) ? given : [given]).map(String);
  }
}

const MINUTES_IN_A_DAY = 1440;

function parseMinutes(given: unknown, text: string): number | undefined {
  if (given instanceof Date) return given.getHours() * 60 + given.getMinutes();
  if (/^\d+$/.test(text)) return Number(text) < MINUTES_IN_A_DAY ? Number(text) : undefined;
  const clock = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(text);
  if (clock === null || Number(clock[1]) > 23 || Number(clock[2]) > 59) return undefined;
  return Number(clock[1]) * 60 + Number(clock[2]);
}

export function choiceNames(setting: DefenderSetting): readonly string[] {
  return setting.type.kind === 'choice' ? Object.keys(setting.type.choices) : [];
}

export function minutesAsTime(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}:00`;
}
