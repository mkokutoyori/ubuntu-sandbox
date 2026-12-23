import { DeviceCatalogRegistry } from '../catalog/DeviceCatalogRegistry';
import { DeviceConfigRegistry } from '../session/DeviceConfigRegistry';
import { BackupKey } from '../values/BackupKey';
import type { BackupSet } from '../catalog/types';
import type { SavedScripts } from '../catalog/StoredScripts';
import type { SavedRmanConfig } from '../session/RmanConfig';

export interface SavedRmanRepository {
  readonly configuration?: SavedRmanConfig;
  readonly backupSets?: readonly BackupSet[];
  readonly scripts?: SavedScripts;
}

export function savedRmanRepository(deviceId: string): SavedRmanRepository | null {
  const listing = DeviceCatalogRegistry.get(deviceId).listAll();
  const backupSets = listing.ok ? listing.value.sets : [];
  const configuration = DeviceConfigRegistry.get(deviceId).save();
  const scripts = DeviceCatalogRegistry.get(deviceId).scripts.save();
  if (backupSets.length === 0 && configuration === undefined && scripts === undefined) return null;
  return {
    ...(configuration === undefined ? {} : { configuration }),
    ...(backupSets.length === 0 ? {} : { backupSets }),
    ...(scripts === undefined ? {} : { scripts }),
  };
}

export function restoreRmanRepository(deviceId: string, saved: SavedRmanRepository): void {
  if (saved.configuration !== undefined) DeviceConfigRegistry.get(deviceId).load(saved.configuration);
  const catalog = DeviceCatalogRegistry.get(deviceId);
  if (saved.scripts !== undefined) catalog.scripts.load(saved.scripts);
  for (const set of saved.backupSets ?? []) {
    catalog.recordBackupSet(set);
    BackupKey.continueAfter({ bsKey: set.bsKey, bpKey: Math.max(0, ...set.pieces.map(piece => piece.key.bpKey)) });
  }
}
