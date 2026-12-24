import { automaticChannelOpening } from '../core/channelAllocation';
import { recidOf } from '../catalog/recovery/CatalogedRepository';
import { ok, err, type Result } from '../core/Result';
import { unknownCopyTargetFailure } from '../core/unknownTarget';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { archivedLogStamp, formatFailureTime, oracleStamp, rmanNowMs, rmanWall } from '../core/pureUtils';
import { inCurrentIncarnation, parseArchivedLogRange, selectArchivedLogs, timesBackedUp } from '../core/archivedLogRange';
import { NO_ARCHIVED_LOG, NO_CONTROLFILE_COPY, NO_DATAFILE_COPY, selectControlfileCopies, selectDatafileCopies } from '../core/datafileCopyListing';

type ChangeStatus = 'AVAILABLE' | 'UNAVAILABLE';


function statusOf(word: string): ChangeStatus {
  return word.toUpperCase() === 'AVAILABLE' ? 'AVAILABLE' : 'UNAVAILABLE';
}

function leadLines(status: ChangeStatus, pool: RmanCommandContext['pool']): string[] {
  return status === 'AVAILABLE' ? automaticChannelOpening(pool) : [];
}

export class ChangeArchivelogStatusCommand implements IRmanCommand<string[]> {
  readonly name = 'CHANGE ARCHIVELOG';

  execute(args: string[], { catalog, ctx, pool }: RmanCommandContext): Result<string[], RmanError> {
    const status = statusOf(args[1] ?? '');
    const snapshot = catalog.listAll();
    if (snapshot.ok === false) return snapshot;
    const selected = selectArchivedLogs(ctx.getArchivedLogs?.() ?? [], parseArchivedLogRange(args[0] ?? 'ALL'), log => timesBackedUp(snapshot.value.sets, log), inCurrentIncarnation(ctx));
    if (selected.length === 0) return ok([...leadLines(status, pool), NO_ARCHIVED_LOG, '']);
    selected.forEach(log => ctx.recordArchivedLogUnavailable?.(log.path, status === 'UNAVAILABLE'));
    return ok([
      ...leadLines(status, pool),
      ...selected.flatMap((log, index) => [`changed archived log ${status.toLowerCase()}`, `archived log file name=${log.path} RECID=${log.recid ?? index + 1} STAMP=${archivedLogStamp(ctx, log)}`]),
      `Changed ${selected.length} objects to ${status} status`,
      '',
    ]);
  }
}

export class ChangeCopyStatusCommand implements IRmanCommand<string[]> {
  readonly name = 'CHANGE COPY';

  execute(args: string[], { catalog, ctx, pool }: RmanCommandContext): Result<string[], RmanError> {
    const specification = args[0] ?? 'ALL';
    const status = statusOf(args[1] ?? '');
    const snapshot = catalog.listAll();
    if (snapshot.ok === false) return snapshot;
    const unknown = unknownCopyTargetFailure(specification, ctx.getDatafiles(), status.toLowerCase(), formatFailureTime(rmanWall(ctx)), () => automaticChannelOpening(pool));
    if (unknown !== null) return err(unknown);
    const tag = /\bTAG '([^']+)'$/i.exec(specification)?.[1]?.toUpperCase();
    const fileNo = /\bOF DATAFILE (\d+)\b/i.exec(specification)?.[1];
    const tablespace = /\bOF TABLESPACE (\S+)/i.exec(specification)?.[1]?.toUpperCase();
    const controlfileOnly = /\bOF CONTROLFILE\b/i.test(specification);
    const everything = fileNo === undefined && tablespace === undefined && !controlfileOnly;
    const datafileCopies = controlfileOnly ? [] : selectDatafileCopies(snapshot.value.sets, ctx, { fileNo, tablespace, tag });
    const controlfileCopies = everything || controlfileOnly ? selectControlfileCopies(snapshot.value.sets, { tag }) : [];
    const missing = [
      ...(!controlfileOnly && datafileCopies.length === 0 ? [NO_DATAFILE_COPY] : []),
      ...((everything || controlfileOnly) && controlfileCopies.length === 0 ? [NO_CONTROLFILE_COPY] : []),
    ];
    const copies = [...datafileCopies, ...controlfileCopies];
    if (copies.length === 0) return ok([...leadLines(status, pool), ...missing, '']);
    for (const set of copies) catalog.setSetStatus(set.bsKey, status);
    return ok([
      ...leadLines(status, pool),
      ...copies.flatMap(set => {
        const kind = set.type === 'CONTROLFILECOPY' ? 'control file copy' : 'datafile copy';
        const piece = set.pieces[0];
        return [`changed ${kind} ${status.toLowerCase()}`, `${kind} file name=${piece.path} RECID=${recidOf(piece)} STAMP=${oracleStamp(ctx, piece.completionTime)}`];
      }),
      `Changed ${copies.length} objects to ${status} status`,
      '',
    ]);
  }
}
