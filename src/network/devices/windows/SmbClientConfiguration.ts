import { SmbConfiguration, type SmbParameterStore, type SmbSettingDefinition } from './SmbConfiguration';

export const SMB_CLIENT_SETTINGS: readonly SmbSettingDefinition[] = [
  { name: 'SkipCertificateCheck', kind: 'boolean', initial: false },
  { name: 'ConnectionCountPerRssNetworkInterface', kind: 'unsigned', initial: 4 },
  { name: 'DirectoryCacheEntriesMax', kind: 'unsigned', initial: 16 },
  { name: 'DirectoryCacheEntrySizeMax', kind: 'unsigned', initial: 0 },
  { name: 'DirectoryCacheLifetime', kind: 'unsigned', initial: 10 },
  { name: 'DisableCompression', kind: 'boolean', initial: false },
  { name: 'DormantFileLimit', kind: 'unsigned', initial: 1023 },
  { name: 'EnableBandwidthThrottling', kind: 'boolean', initial: true },
  { name: 'EnableByteRangeLockingOnReadOnlyFiles', kind: 'boolean', initial: true },
  { name: 'EnableInsecureGuestLogons', kind: 'boolean', initial: false, registryValue: 'AllowInsecureGuestAuth' },
  { name: 'EnableLargeMtu', kind: 'boolean', initial: true },
  { name: 'EnableLoadBalanceScaleOut', kind: 'boolean', initial: true },
  { name: 'EnableMultiChannel', kind: 'boolean', initial: true },
  { name: 'EnableSecuritySignature', kind: 'boolean', initial: true, registryValue: 'EnableSecuritySignature' },
  { name: 'ExtendedSessionTimeout', kind: 'unsigned', initial: 1000 },
  { name: 'FileInfoCacheEntriesMax', kind: 'unsigned', initial: 64 },
  { name: 'FileInfoCacheLifetime', kind: 'unsigned', initial: 10 },
  { name: 'FileNotFoundCacheEntriesMax', kind: 'unsigned', initial: 128 },
  { name: 'FileNotFoundCacheLifetime', kind: 'unsigned', initial: 5 },
  { name: 'ForceSMBEncryptionOverQuic', kind: 'boolean', initial: false },
  { name: 'KeepConn', kind: 'unsigned', initial: 600 },
  { name: 'MaxCmds', kind: 'unsigned', initial: 50 },
  { name: 'MaximumConnectionCountPerServer', kind: 'unsigned', initial: 32 },
  { name: 'OplocksDisabled', kind: 'boolean', initial: false },
  { name: 'RequestCompression', kind: 'boolean', initial: false },
  { name: 'RequireSecuritySignature', kind: 'boolean', initial: false, registryValue: 'RequireSecuritySignature' },
  { name: 'SessionTimeout', kind: 'unsigned', initial: 60 },
  { name: 'UseOpportunisticLocking', kind: 'boolean', initial: true },
  { name: 'WindowSizeThreshold', kind: 'unsigned', initial: 1 },
  { name: 'EncryptionCiphers', kind: 'string', initial: 'AES_128_GCM, AES_128_CCM, AES_256_GCM, AES_256_CCM' },
];

export class SmbClientConfiguration extends SmbConfiguration {
  constructor(store?: SmbParameterStore) {
    super(SMB_CLIENT_SETTINGS, store);
  }
}
