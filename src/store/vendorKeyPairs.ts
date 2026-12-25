import type { Equipment } from '@/network/equipment/Equipment';
import { Router } from '@/network/devices/Router';
import { Switch } from '@/network/devices/Switch';
import type { Keypair } from '@/network/devices/router/security/KeypairService';
import type { CryptoRsaKey } from '@/network/devices/router/security/CiscoSecurityConfig';
import { getSecurityConfig } from '@/network/devices/shells/cisco/CiscoSecurityCommands';

export interface VendorKeyPairs {
  readonly iosRsaKeys?: readonly CryptoRsaKey[];
  readonly localKeyPairs?: readonly Keypair[];
}

export function captureVendorKeyPairs(device: Equipment): VendorKeyPairs | undefined {
  if (!(device instanceof Router || device instanceof Switch)) return undefined;
  const iosRsaKeys = getSecurityConfig(device).cryptoKeys;
  const localKeyPairs = device.getKeypairService().list();
  if (iosRsaKeys.length === 0 && localKeyPairs.length === 0) return undefined;
  return {
    ...(iosRsaKeys.length > 0 ? { iosRsaKeys: iosRsaKeys.map((key) => ({ ...key })) } : {}),
    ...(localKeyPairs.length > 0 ? { localKeyPairs: localKeyPairs.map((pair) => ({ ...pair })) } : {}),
  };
}

export function restoreVendorKeyPairs(device: Router | Switch, saved: VendorKeyPairs): void {
  if (saved.iosRsaKeys) getSecurityConfig(device).cryptoKeys = saved.iosRsaKeys.map((key) => ({ ...key }));
  if (saved.localKeyPairs) device.getKeypairService().restore(saved.localKeyPairs);
  device._refreshSshAvailability();
}
