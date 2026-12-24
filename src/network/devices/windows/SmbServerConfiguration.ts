export type SmbServerSettingValue = boolean | number | string;

type SettingKind = 'boolean' | 'unsigned' | 'string';

interface SettingDefinition {
  readonly name: string;
  readonly kind: SettingKind;
  readonly initial: SmbServerSettingValue;
}

const SETTINGS: readonly SettingDefinition[] = [
  { name: 'AnnounceComment', kind: 'string', initial: '' },
  { name: 'AnnounceServer', kind: 'boolean', initial: false },
  { name: 'AsynchronousCredits', kind: 'unsigned', initial: 512 },
  { name: 'AuditClientCertificateAccess', kind: 'boolean', initial: false },
  { name: 'AuditSmb1Access', kind: 'boolean', initial: false },
  { name: 'AutoDisconnectTimeout', kind: 'unsigned', initial: 15 },
  { name: 'AutoShareServer', kind: 'boolean', initial: true },
  { name: 'AutoShareWorkstation', kind: 'boolean', initial: true },
  { name: 'CachedOpenLimit', kind: 'unsigned', initial: 10 },
  { name: 'DisableCompression', kind: 'boolean', initial: false },
  { name: 'DisableSmbEncryptionOnSecureConnection', kind: 'boolean', initial: true },
  { name: 'DurableHandleV2TimeoutInSeconds', kind: 'unsigned', initial: 180 },
  { name: 'EnableAuthenticateUserSharing', kind: 'boolean', initial: false },
  { name: 'EnableDownlevelTimewarp', kind: 'boolean', initial: false },
  { name: 'EnableForcedLogoff', kind: 'boolean', initial: true },
  { name: 'EnableLeasing', kind: 'boolean', initial: true },
  { name: 'EnableMultiChannel', kind: 'boolean', initial: true },
  { name: 'EnableOplocks', kind: 'boolean', initial: true },
  { name: 'EnableSecuritySignature', kind: 'boolean', initial: false },
  { name: 'EnableSMB1Protocol', kind: 'boolean', initial: false },
  { name: 'EnableSMB2Protocol', kind: 'boolean', initial: true },
  { name: 'EnableSMBQUIC', kind: 'boolean', initial: true },
  { name: 'EnableStrictNameChecking', kind: 'boolean', initial: true },
  { name: 'EncryptData', kind: 'boolean', initial: false },
  { name: 'EncryptionCiphers', kind: 'string', initial: 'AES_128_GCM, AES_128_CCM, AES_256_GCM, AES_256_CCM' },
  { name: 'IrpStackSize', kind: 'unsigned', initial: 15 },
  { name: 'KeepAliveTime', kind: 'unsigned', initial: 2 },
  { name: 'MaxChannelPerSession', kind: 'unsigned', initial: 32 },
  { name: 'MaxMpxCount', kind: 'unsigned', initial: 50 },
  { name: 'MaxSessionPerConnection', kind: 'unsigned', initial: 16384 },
  { name: 'MaxThreadsPerQueue', kind: 'unsigned', initial: 20 },
  { name: 'MaxWorkItems', kind: 'unsigned', initial: 1 },
  { name: 'NullSessionPipes', kind: 'string', initial: '' },
  { name: 'NullSessionShares', kind: 'string', initial: '' },
  { name: 'OplockBreakWait', kind: 'unsigned', initial: 35 },
  { name: 'PendingClientTimeoutInSeconds', kind: 'unsigned', initial: 120 },
  { name: 'RejectUnencryptedAccess', kind: 'boolean', initial: true },
  { name: 'RequestCompression', kind: 'boolean', initial: false },
  { name: 'RequireSecuritySignature', kind: 'boolean', initial: false },
  { name: 'RestrictNamedpipeAccessViaQuic', kind: 'boolean', initial: true },
  { name: 'ServerHidden', kind: 'boolean', initial: true },
  { name: 'Smb2CreditsMax', kind: 'unsigned', initial: 8192 },
  { name: 'Smb2CreditsMin', kind: 'unsigned', initial: 512 },
  { name: 'SmbServerNameHardeningLevel', kind: 'unsigned', initial: 0 },
  { name: 'TreatHostAsStableStorage', kind: 'boolean', initial: false },
  { name: 'ValidateAliasNotCircular', kind: 'boolean', initial: true },
  { name: 'ValidateShareScope', kind: 'boolean', initial: true },
  { name: 'ValidateShareScopeNotAliased', kind: 'boolean', initial: true },
  { name: 'ValidateTargetName', kind: 'boolean', initial: true },
];

const BY_LOWER_NAME = new Map(SETTINGS.map((setting) => [setting.name.toLowerCase(), setting]));

export type SmbServerSettingResult = { ok: true } | { ok: false; message: string };

export class SmbServerConfiguration {
  private readonly values = new Map<string, SmbServerSettingValue>(SETTINGS.map((setting) => [setting.name, setting.initial]));

  static settingNames(): readonly string[] {
    return SETTINGS.map((setting) => setting.name);
  }

  static kindOf(name: string): SettingKind | undefined {
    return BY_LOWER_NAME.get(name.toLowerCase())?.kind;
  }

  snapshot(): Array<[string, SmbServerSettingValue]> {
    return SETTINGS.map((setting) => [setting.name, this.values.get(setting.name) as SmbServerSettingValue]);
  }

  get(name: string): SmbServerSettingValue | undefined {
    const setting = BY_LOWER_NAME.get(name.toLowerCase());
    return setting === undefined ? undefined : this.values.get(setting.name);
  }

  set(name: string, value: SmbServerSettingValue): SmbServerSettingResult {
    const setting = BY_LOWER_NAME.get(name.toLowerCase());
    if (setting === undefined) return { ok: false, message: `A parameter cannot be found that matches parameter name '${name}'.` };
    if (setting.kind === 'boolean' && typeof value !== 'boolean') return { ok: false, message: `Cannot convert value "${String(value)}" to type "System.Boolean".` };
    if (setting.kind === 'unsigned' && !(typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 4294967295)) {
      return { ok: false, message: `Cannot convert value "${String(value)}" to type "System.UInt32".` };
    }
    if (setting.kind === 'string' && typeof value !== 'string') return { ok: false, message: `Cannot convert value "${String(value)}" to type "System.String".` };
    this.values.set(setting.name, value);
    return { ok: true };
  }
}
