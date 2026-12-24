import { automaticChannelOpening } from '../core/channelAllocation';
import { ok, err, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { formatFailureTime, rmanWall } from '../core/pureUtils';
import { inCurrentIncarnation, parseArchivedLogRange, selectArchivedLogs, timesBackedUp } from '../core/archivedLogRange';
import { RMAN_ERRORS, rmanMessage, rmanStackAfter } from '../core/RmanMessages';
import { changeAvailability, type AvailabilityStatus } from '../core/availabilityChange';
import { archivedLogAvailability, channelWidth, pieceAvailability } from '../core/pieceAvailability';
import { chosenCopies } from '../core/copyChoice';
import { NO_ARCHIVED_LOG } from '../core/datafileCopyListing';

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
      ...changeAvailability(selected.map(log => archivedLogAvailability(log, context)), status, channelWidth(status, context)),
      '',
    ]);
  }
}

export class ChangeCopyStatusCommand implements IRmanCommand<string[]> {
  readonly name = 'CHANGE COPY';

  execute(args: string[], context: RmanCommandContext): Result<string[], RmanError> {
    const { catalog, ctx, pool } = context;
    const target = args[0] ?? 'COPY';
    const status = statusOf(args[1] ?? '');
    const snapshot = catalog.listAll();
    if (snapshot.ok === false) return snapshot;
    const choice = chosenCopies(target, snapshot.value.sets, ctx);
    const refusal = 'refusal' in choice ? choice.refusal : /^DATAFILECOPY\b/i.test(target) && choice.copies.length === 0 ? [RMAN_ERRORS.RMAN_20230] : null;
    if ('refusal' in choice || refusal !== null) {
      return err(rmanStackAfter(leadLines(status, pool), rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, status.toLowerCase(), formatFailureTime(rmanWall(ctx))), ...(refusal ?? [])));
    }
    if (choice.copies.length + choice.archivedLogs.length === 0) return ok([...leadLines(status, pool), ...choice.missing, '']);
    return ok([
      ...leadLines(status, pool),
      ...changeAvailability([
        ...choice.copies.map(set => pieceAvailability(set.type === 'CONTROLFILECOPY' ? 'control file copy' : 'datafile copy', set.pieces[0], context)),
        ...choice.archivedLogs.map(log => archivedLogAvailability(log, context)),
      ], status, channelWidth(status, context)),
      '',
    ]);
  }
}
