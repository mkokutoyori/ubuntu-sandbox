import type { TlsProtocolVersion } from '@/network/tls/legacy/legacyCipherSuites';
import { readRegistryValue, type RegistryValueReader } from './registryValue';

const PROTOCOLS_KEY = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\SecurityProviders\\SCHANNEL\\Protocols';
const VERSIONS: readonly TlsProtocolVersion[] = ['1.0', '1.1', '1.2', '1.3'];

export interface SchannelServerPolicy {
  readonly protocols: readonly TlsProtocolVersion[];
  readonly securityLevel: number;
}

export function schannelServerPolicy(registry: RegistryValueReader): SchannelServerPolicy {
  const offered = (version: TlsProtocolVersion): boolean => {
    const key = `${PROTOCOLS_KEY}\\TLS ${version}\\Server`;
    const enabled = readRegistryValue(registry, key, 'Enabled');
    const offByDefault = readRegistryValue(registry, key, 'DisabledByDefault');
    return Number(enabled ?? 1) !== 0 && Number(offByDefault ?? 0) === 0;
  };
  return { protocols: VERSIONS.filter(offered), securityLevel: 0 };
}
