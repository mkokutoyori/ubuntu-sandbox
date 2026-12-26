import type { Router } from '@/network/devices/Router';
import type { Switch } from '@/network/devices/Switch';
import type { Keypair } from '@/network/devices/router/security/KeypairService';

export function captureHuaweiKeyPairs(device: Router | Switch): readonly Keypair[] | undefined {
  const pairs = device.getKeypairService().list();
  return pairs.length > 0 ? pairs.map((pair) => ({ ...pair })) : undefined;
}

export function restoreHuaweiKeyPairs(device: Router | Switch, saved: readonly Keypair[]): void {
  device.getKeypairService().restore(saved);
  device._refreshSshAvailability();
}
