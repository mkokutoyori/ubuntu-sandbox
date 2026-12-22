import { readRegistryValue, type RegistryValueReader } from './registryValue';
import { firewallIsOn, type FirewallProfileName, type NetFirewallProfileRow } from './netFirewallProfile';

const DISABLE_STEALTH_MODE = 'DisableStealthMode';
const POLICY_ROOT = 'HKLM\\SOFTWARE\\Policies\\Microsoft\\WindowsFirewall';
const LOCAL_ROOT = 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\SharedAccess\\Parameters\\FirewallPolicy';

const LOCAL_PROFILE_KEY: Readonly<Record<FirewallProfileName, string>> = {
  Domain: 'DomainProfile', Private: 'StandardProfile', Public: 'PublicProfile',
};

export function stealthModeHidesClosedPorts(profile: NetFirewallProfileRow, registry: RegistryValueReader): boolean {
  if (!firewallIsOn(profile)) return false;
  const configured = [`${POLICY_ROOT}\\${profile.name}Profile`, `${LOCAL_ROOT}\\${LOCAL_PROFILE_KEY[profile.name]}`]
    .map((key) => readRegistryValue(registry, key, DISABLE_STEALTH_MODE))
    .find((value) => value !== undefined);
  return Number(configured ?? 0) !== 1;
}
