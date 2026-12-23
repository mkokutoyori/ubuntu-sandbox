/**
 * DeviceCatalogRegistry — singleton qui mappe un deviceId vers son
 * InMemoryRmanCatalog persistant.
 *
 * Sans ça, chaque session RMAN possédait son propre catalog qui mourait
 * à la `dispose()` : les backups écrits par la session #1 disparaissaient
 * pour la session #2, ce qui rendait les scénarios "shutdown → mount →
 * restore" inutilisables.
 *
 * Maintenant : un seul catalog par device (par OracleDatabase, en pratique),
 * que les sessions successives partagent. Le catalog vit aussi longtemps
 * que le device est dans le registre.
 *
 * `removeOracleDatabase(deviceId)` (côté terminal/commands/database.ts)
 * devrait appeler `DeviceCatalogRegistry.dispose(deviceId)` pour libérer
 * proprement le bus interne.
 */

import { provideBackupSetKeeps, provideDatafileCopies, type DatafileCopyRecord } from '@/database/oracle/views/DatafileCopySource';
import { hasKeepAttributes, keepOptions } from './keep';
import { InMemoryRmanCatalog } from './InMemoryRmanCatalog';
import type { BackupSet, PieceStatus } from './types';

const _catalogs = new Map<string, InMemoryRmanCatalog>();

export const DeviceCatalogRegistry = {
  /** Get-or-create — la même instance pour toute la durée de vie du device. */
  get(deviceId: string): InMemoryRmanCatalog {
    let c = _catalogs.get(deviceId);
    if (!c) {
      c = new InMemoryRmanCatalog();
      _catalogs.set(deviceId, c);
    }
    return c;
  },

  /** Libère le catalog pour un device. Idempotent. */
  dispose(deviceId: string): void {
    const c = _catalogs.get(deviceId);
    if (!c) return;
    c.dispose();
    _catalogs.delete(deviceId);
  },

  /** Visible-for-test : remet le registre à zéro. */
  _reset(): void {
    for (const c of _catalogs.values()) c.dispose();
    _catalogs.clear();
  },

  /** Visible-for-test : count des catalogs en cache. */
  _size(): number { return _catalogs.size; },
};

const STATUS_CODES: Readonly<Record<PieceStatus, DatafileCopyRecord['status']>> = { AVAILABLE: 'A', EXPIRED: 'X', UNAVAILABLE: 'U', DELETED: 'D' };

function copyRecord(set: BackupSet, deleted: boolean): DatafileCopyRecord {
  const [piece] = set.pieces;
  const [file] = set.datafiles;
  const keep = hasKeepAttributes(set);
  return {
    recid: piece.key.bpKey, name: piece.path, tag: set.tag.label, fileNo: set.type === 'CONTROLFILECOPY' ? 0 : file?.fileNo ?? 0,
    checkpointScn: file?.ckpScn.value ?? piece.checkpointScn.value, checkpointTime: file?.ckpTime ?? set.completionTime, incrementalLevel: null,
    bytes: set.sizeBytes, status: deleted ? 'D' : STATUS_CODES[piece.status], completedAt: set.completionTime,
    keep, keepUntil: set.keepUntilMs ?? null, keepLogs: set.keepLogs === true,
  };
}

provideDatafileCopies(deviceId => {
  const catalog = _catalogs.get(deviceId);
  if (catalog === undefined) return [];
  const listing = catalog.listAll();
  const present = listing.ok ? listing.value.sets.filter(set => set.type === 'DATAFILECOPY' || set.type === 'CONTROLFILECOPY') : [];
  return [...present.map(set => copyRecord(set, false)), ...catalog.deletedCopies().map(set => copyRecord(set, true))].sort((a, b) => a.recid - b.recid);
});

provideBackupSetKeeps(deviceId => {
  const listing = _catalogs.get(deviceId)?.listAll();
  const kept = listing?.ok === true ? listing.value.sets.filter(hasKeepAttributes) : [];
  return new Map(kept.map(set => [set.bsKey, { until: set.keepUntilMs ?? null, options: keepOptions(set) }]));
});
