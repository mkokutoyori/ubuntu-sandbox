import type { IRmanCatalogRepository } from '../catalog/IRmanCatalogRepository';
import type { BackupSet } from '../catalog/types';
import { BackupSetFactory } from '../catalog/BackupSetFactory';
import { RmanTag } from '../values/RmanTag';
import { Scn } from '../values/Scn';
import type { DatafileInfo, IRmanOracleContext } from '../integration/IRmanOracleContext';
import type { RmanError } from './RmanError';
import { ok, type Result } from './Result';
import { datafileCheckpointScn } from './mediaRecovery';
import { rmanNowMs } from './pureUtils';

export function exchangeWithCopy(ctx: IRmanOracleContext, catalog: IRmanCatalogRepository, file: DatafileInfo, copy: BackupSet): Result<void, RmanError> {
  const dropped = catalog.deleteBackupSet(copy.bsKey);
  if (dropped.ok === false) return dropped;
  const taken = copy.datafiles.find(entry => entry.fileNo === file.fileNo);
  ctx.setDatafileNeedsRecovery?.(file.fileNo, true, taken === undefined ? undefined : { scn: taken.ckpScn.value, timeMs: taken.ckpTime });
  ctx.setDatafileCopyTag?.(file.fileNo, copy.pieces[0].tag.label);
  if (!ctx.vfs.fileExists(file.path)) return ok(undefined);
  const former = ctx.vfs.readFile(file.path);
  const scn = (former.ok ? datafileCheckpointScn(new TextDecoder().decode(former.value)) : undefined) ?? ctx.getCheckpointScn?.() ?? 0;
  const stamped = Scn.of(scn);
  const recorded = catalog.recordBackupSet(BackupSetFactory.createBackupSet({
    scn, type: 'DATAFILECOPY', level: 0, path: file.path, sizeBytes: file.sizeBytes, tag: RmanTag.of(file.copyTag ?? ''), nowMs: rmanNowMs(ctx), elapsedMs: 0,
    datafiles: [Object.freeze({ fileNo: file.fileNo, level: 0 as 0 | 1, ckpScn: stamped.ok ? stamped.value : Scn.ZERO, ckpTime: rmanNowMs(ctx), path: file.path })],
  }));
  return recorded.ok === false ? recorded : ok(undefined);
}
