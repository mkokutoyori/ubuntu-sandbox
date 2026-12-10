import { ok, err, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { JobBuilder } from '../job/JobBuilder';
import { RMAN_ERRORS, rmanMessage, rmanStackAfter } from '../core/RmanMessages';
import { formatFailureTime, rmanWall } from '../core/pureUtils';
import { selectBackupSetsByFilter } from '../core/backupSelection';
import { parseArchivedLogRange, selectArchivedLogs, timesBackedUp } from '../core/archivedLogRange';
import { NO_ARCHIVED_LOG, NO_DATAFILE_COPY, selectDatafileCopies } from '../core/datafileCopyListing';

const CHANNEL = ['allocated channel: ORA_DISK_1', 'channel ORA_DISK_1: SID=100 device type=DISK'];
const NO_BACKUP = 'specification does not match any backup in the repository';

export type CrosscheckSelection = 'FILTER' | 'BACKUPSET' | 'BACKUPPIECE' | 'ARCHIVELOG' | 'COPY';

function likePattern(pattern: string): RegExp {
  const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.');
  return new RegExp(`^${escaped}$`);
}

export class CrosscheckSelectionCommand implements IRmanCommand<void> {
  readonly name = 'CROSSCHECK';
  constructor(private readonly selection: CrosscheckSelection) {}

  execute(args: string[], { engine, catalog, ctx }: RmanCommandContext): Result<void, RmanError> {
    const specification = args[0] ?? '';
    const snapshot = catalog.listAll();
    if (snapshot.ok === false) return snapshot;
    const backups = snapshot.value.sets.filter(set => set.type !== 'DATAFILECOPY' && set.type !== 'CONTROLFILECOPY');
    const failure = (...lines: string[]): Result<void, RmanError> =>
      err(rmanStackAfter(CHANNEL, rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'crosscheck', formatFailureTime(rmanWall(ctx))), ...lines));
    switch (this.selection) {
      case 'FILTER': {
        const selected = selectBackupSetsByFilter(specification, backups, ctx);
        const fileNos = /\bOF DATAFILE (\d+)\b/i.exec(specification)?.[1];
        const tablespaces = /\bOF TABLESPACE (\S+)/i.exec(specification)?.[1];
        return engine.run(JobBuilder.crosscheck('BACKUP', { fileNos, tablespaces, ...(selected.length === 0 ? { emptyMessage: NO_BACKUP } : { setKeys: selected.map(set => set.bsKey).join(',') }) }));
      }
      case 'BACKUPSET': {
        const wanted = specification.split(',').map(key => Number(key.trim()));
        if (wanted.some(key => !backups.some(set => set.bsKey === key))) return failure(RMAN_ERRORS.RMAN_20215, RMAN_ERRORS.RMAN_06159);
        return engine.run(JobBuilder.crosscheck('BACKUP', { setKeys: wanted.join(',') }));
      }
      case 'BACKUPPIECE': {
        const piece = snapshot.value.pieces.find(candidate => candidate.path === specification && backups.some(set => set.bsKey === candidate.bsKey));
        if (piece === undefined) return failure(RMAN_ERRORS.RMAN_20260, RMAN_ERRORS.RMAN_06092);
        return engine.run(JobBuilder.crosscheck('BACKUP', { pieceKeys: String(piece.key.bpKey) }));
      }
      case 'ARCHIVELOG': {
        const like = /\bLIKE '([^']*)'/i.exec(specification)?.[1];
        const range = parseArchivedLogRange(specification);
        const pattern = like === undefined ? null : likePattern(like);
        const selected = selectArchivedLogs(ctx.getArchivedLogs?.() ?? [], range, log => timesBackedUp(snapshot.value.sets, log)).filter(log => pattern === null || pattern.test(log.path));
        return engine.run(JobBuilder.crosscheck('ARCHIVELOG', selected.length === 0 ? { emptyMessage: NO_ARCHIVED_LOG } : { logs: selected.map(log => `${log.thread}:${log.sequence}`).join(',') }));
      }
      case 'COPY': {
        const fileNo = /\bOF DATAFILE (\d+)\b/i.exec(specification)?.[1];
        const tablespace = /\bOF TABLESPACE (\S+)/i.exec(specification)?.[1]?.toUpperCase();
        const copies = selectDatafileCopies(snapshot.value.sets, ctx, { fileNo, tablespace });
        return engine.run(JobBuilder.crosscheck('DATAFILECOPY', copies.length === 0 ? { emptyMessage: NO_DATAFILE_COPY } : { setKeys: copies.map(set => set.bsKey).join(',') }));
      }
    }
  }
}
