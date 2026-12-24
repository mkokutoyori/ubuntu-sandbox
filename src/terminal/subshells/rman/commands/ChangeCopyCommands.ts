import { automaticChannelOpening } from '../core/channelAllocation';
import { ok, err, type Result } from '../core/Result';
import { unknownCopyTargetFailure } from '../core/unknownTarget';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { archivedLogStamp, formatFailureTime, rmanNowMs, rmanWall } from '../core/pureUtils';
import { inCurrentIncarnation, parseArchivedLogRange, selectArchivedLogs, timesBackedUp } from '../core/archivedLogRange';
import { RMAN_ERRORS, rmanMessage, rmanStackAfter } from '../core/RmanMessages';
import { changeAvailability, type AvailabilityStatus } from '../core/availabilityChange';
import { channelWidth, pieceAvailability } from '../core/pieceAvailability';
import { requiredDatafileCopies } from '../core/datafileCopySpecification';
import { copiesInListingOrder, NO_ARCHIVED_LOG, NO_CONTROLFILE_COPY, NO_DATAFILE_COPY, selectControlfileCopies, selectDatafileCopies } from '../core/datafileCopyListing';

function statusOf(word: string): AvailabilityStatus {
  return word.toUpperCase() === 'AVAILABLE' ? 'AVAILABLE' : 'UNAVAILABLE';
}

function leadLines(status: AvailabilityStatus, pool: RmanCommandContext['pool']): string[] {
  return status === 'AVAILABLE' ? automaticChannelOpening(pool) : [];
}

export class ChangeArchivelogStatusCommand implements IRmanCommand<string[]> {
  readonly name = 'CHANGE ARCHIVELOG';

  execute(args: string[], context: RmanCommandContext): Result<string[], RmanError> {
    const { catalog, ctx, pool } = context;
    const status = statusOf(args[1] ?? '');
    const snapshot = catalog.listAll();
    if (snapshot.ok === false) return snapshot;
    const selected = selectArchivedLogs(ctx.getArchivedLogs?.() ?? [], parseArchivedLogRange(args[0] ?? 'ALL'), log => timesBackedUp(snapshot.value.sets, log), inCurrentIncarnation(ctx));
    if (selected.length === 0) return ok([...leadLines(status, pool), NO_ARCHIVED_LOG, '']);
    return ok([
      ...leadLines(status, pool),
      ...changeAvailability(selected.map((log, index) => ({
        kind: 'archived log', path: log.path, identity: `RECID=${log.recid ?? index + 1} STAMP=${archivedLogStamp(ctx, log)}`,
        present: ctx.vfs.fileExists(log.path),
        change: verdict => (verdict === 'EXPIRED' ? ctx.recordArchivedLogExpired?.(log.path, true) : ctx.recordArchivedLogUnavailable?.(log.path, verdict === 'UNAVAILABLE')),
      })), status, channelWidth(status, context)),
      '',
    ]);
  }
}

export class ChangeCopyStatusCommand implements IRmanCommand<string[]> {
  readonly name = 'CHANGE COPY';
  constructor(private readonly datafilesOnly = false) {}

  execute(args: string[], context: RmanCommandContext): Result<string[], RmanError> {
    const { catalog, ctx, pool } = context;
    const specification = args[0] ?? 'ALL';
    const status = statusOf(args[1] ?? '');
    const snapshot = catalog.listAll();
    if (snapshot.ok === false) return snapshot;
    const choice = this.datafilesOnly ? requiredDatafileCopies(specification, snapshot.value.sets, ctx) : null;
    if (choice !== null && 'refusal' in choice) {
      return err(rmanStackAfter(leadLines(status, pool), rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, status.toLowerCase(), formatFailureTime(rmanWall(ctx))), ...choice.refusal));
    }
    const unknown = unknownCopyTargetFailure(specification, ctx.getDatafiles(), status.toLowerCase(), formatFailureTime(rmanWall(ctx)), () => automaticChannelOpening(pool));
    if (unknown !== null) return err(unknown);
    const tag = /\bTAG '([^']+)'$/i.exec(specification)?.[1]?.toUpperCase();
    const fileNo = /\bOF DATAFILE (\d+)\b/i.exec(specification)?.[1];
    const tablespace = /\bOF TABLESPACE (\S+)/i.exec(specification)?.[1]?.toUpperCase();
    const controlfileOnly = /\bOF CONTROLFILE\b/i.test(specification);
    const everything = fileNo === undefined && tablespace === undefined && !controlfileOnly && !this.datafilesOnly;
    const datafileCopies = choice !== null && 'copies' in choice ? choice.copies : controlfileOnly ? [] : selectDatafileCopies(snapshot.value.sets, ctx, { fileNo, tablespace, tag });
    const controlfileCopies = everything || controlfileOnly ? selectControlfileCopies(snapshot.value.sets, { tag }) : [];
    const missing = [
      ...(!controlfileOnly && datafileCopies.length === 0 ? [NO_DATAFILE_COPY] : []),
      ...((everything || controlfileOnly) && controlfileCopies.length === 0 ? [NO_CONTROLFILE_COPY] : []),
    ];
    const copies = copiesInListingOrder([...datafileCopies, ...controlfileCopies]);
    if (copies.length === 0) return ok([...leadLines(status, pool), ...missing, '']);
    return ok([
      ...leadLines(status, pool),
      ...changeAvailability(copies.map(set => pieceAvailability(set.type === 'CONTROLFILECOPY' ? 'control file copy' : 'datafile copy', set.pieces[0], context)), status, channelWidth(status, context)),
      '',
    ]);
  }
}
