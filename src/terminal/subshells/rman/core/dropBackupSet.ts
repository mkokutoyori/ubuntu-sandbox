import type { BackupSet } from '../catalog/types';
import type { IRmanCatalogRepository } from '../catalog/IRmanCatalogRepository';
import type { IRmanOracleContext } from '../integration/IRmanOracleContext';

export function dropBackupSet(ctx: IRmanOracleContext, catalog: IRmanCatalogRepository, set: BackupSet): readonly BackupSet['pieces'][number][] {
  for (const piece of set.pieces) {
    ctx.vfs.deleteFile(piece.path);
    ctx.recordBackupPieceDeleted?.(piece.path);
  }
  catalog.deleteBackupSet(set.bsKey, set.pieces.map(piece => piece.key.bpKey));
  return set.pieces;
}
