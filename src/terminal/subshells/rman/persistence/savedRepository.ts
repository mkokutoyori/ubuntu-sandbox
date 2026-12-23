import { DeviceCatalogRegistry } from '../catalog/DeviceCatalogRegistry';
import { DeviceConfigRegistry } from '../session/DeviceConfigRegistry';
import { BackupKey } from '../values/BackupKey';
import type { BackupSet } from '../catalog/types';
import type { SavedRmanConfig } from '../session/RmanConfig';

export interface SavedRmanRepository {
  readonly configuration?: SavedRmanConfig;
  readonly backupSets?: readonly BackupSet[];
  readonly deletedCopies?: readonly BackupSet[];
}

export function savedRmanRepository(deviceId: string): SavedRmanRepository | null {
  const listing = DeviceCatalogRegistry.get(deviceId).listAll();
  const backupSets = listing.ok ? listing.value.sets : [];
  const configuration = DeviceConfigRegistry.get(deviceId).save();
  const deletedCopies = DeviceCatalogRegistry.get(deviceId).deletedCopies();
  if (backupSets.length === 0 && deletedCopies.length === 0 && configuration === undefined) return null;
  return {
    ...(configuration === undefined ? {} : { configuration }),
    ...(backupSets.length === 0 ? {} : { backupSets }),
    ...(deletedCopies.length === 0 ? {} : { deletedCopies }),
  };
}

export function restoreRmanRepository(deviceId: string, saved: SavedRmanRepository): void {
  if (saved.configuration !== undefined) DeviceConfigRegistry.get(deviceId).load(saved.configuration);
  const catalog = DeviceCatalogRegistry.get(deviceId);
  for (const set of saved.backupSets ?? []) {
    catalog.recordBackupSet(set);
    BackupKey.continueAfter({ bsKey: set.bsKey, bpKey: Math.max(0, ...set.pieces.map(piece => piece.key.bpKey)) });
  }
  for (const copy of saved.deletedCopies ?? []) catalog.rememberDeletedCopy(copy);
}

export function forgetRmanRepository(deviceId: string): void {
  DeviceCatalogRegistry.dispose(deviceId);
  DeviceConfigRegistry.dispose(deviceId);
}
