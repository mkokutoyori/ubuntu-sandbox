/**
 * ChangeCommand — CHANGE {BACKUPSET k[,k] | BACKUP [TAG 't'] [OF ...] [COMPLETED BEFORE|AFTER ...]}
 * {UNAVAILABLE | AVAILABLE | NOKEEP | KEEP UNTIL TIME 't' | KEEP FOREVER}.
 * DELETE and UNCATALOG are the DeleteCommand's confirmation flow (see the dispatcher).
 */

import { automaticChannelOpening } from '../core/channelAllocation';
import { KEPT_FOREVER } from '../catalog/keep';
import { changeAvailability } from '../core/availabilityChange';
import { channelWidth, pieceAvailability } from '../core/pieceAvailability';
import { ok, err, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { RMAN_ERRORS, rmanMessage, rmanStack, rmanStackAfter } from '../core/RmanMessages';
import { formatFailureTime, formatOracleDate, oracleStamp, rmanNowMs, rmanWall } from '../core/pureUtils';
import { parseRmanTime } from '../core/completedTime';
import { chosenBackups } from '../core/backupChoice';
import type { BackupSet } from '../catalog/types';
import { NO_BACKUP } from '../core/datafileCopyListing';

const KEEP_COMMAND = 'KEEP';

export class ChangeCommand implements IRmanCommand<string[]> {
  readonly name = 'CHANGE';

  execute(args: string[], context: RmanCommandContext): Result<string[], RmanError> {
    const { catalog, ctx, recoveryCatalog, pool } = context;
    const scope = args[0] ?? '';
    const action = (args[1] ?? '').toUpperCase().replace(/\s+/g, ' ');
    const snapshot = catalog.listAll();
    if (snapshot.ok === false) return snapshot;
    const verb = action === 'AVAILABLE' || action === 'UNAVAILABLE' ? action.toLowerCase() : KEEP_COMMAND;
    const channel = action === 'UNAVAILABLE' ? [] : automaticChannelOpening(pool);
    if (action === 'UNAVAILABLE' && /^BACKUPPIECE\b.*\sDEVICE TYPE \w+$/i.test(scope)) return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, verb, formatFailureTime(rmanWall(ctx))), RMAN_ERRORS.RMAN_06142));
    const choice = chosenBackups(scope, snapshot.value.sets, ctx);
    if ('refusal' in choice) return err(rmanStackAfter(channel, rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, verb, formatFailureTime(rmanWall(ctx))), ...choice.refusal));
    const selected = choice.sets;
    if (selected.length === 0) return ok([...channel, NO_BACKUP, '']);

    if (action === 'KEEP FOREVER' && recoveryCatalog == null) {
      return err(rmanStackAfter(channel, rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, KEEP_COMMAND, formatFailureTime(rmanWall(ctx))), RMAN_ERRORS.RMAN_06522));
    }
    const setLine = (set: BackupSet): string => `backup set key=${set.bsKey} RECID=${set.recid ?? set.bsKey} STAMP=${oracleStamp(ctx, set.pieces[0]?.completionTime ?? set.completionTime)}`;
    if (action === 'KEEP FOREVER') {
      for (const set of selected) catalog.setSetKeep(set.bsKey, 'forever');
      return ok([...channel, ...selected.flatMap(set => ['keep attributes for the backup are changed', KEPT_FOREVER, setLine(set)]), '']);
    }
    const keepUntil = /^KEEP UNTIL TIME '([^']+)'$/i.exec(args[1] ?? '')?.[1];
    if (keepUntil !== undefined) {
      const until = parseRmanTime(keepUntil, rmanNowMs(ctx), ctx.hostZoneName?.());
      if (until === null) return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, KEEP_COMMAND, formatFailureTime(rmanWall(ctx))), rmanMessage(RMAN_ERRORS.RMAN_01009_SET_UNTIL_TIME)));
      for (const set of selected) catalog.setSetKeep(set.bsKey, until);
      return ok([...channel, ...selected.flatMap(set => [
        'keep attributes for the backup are changed',
        `backup will be obsolete on date ${formatOracleDate(rmanWall(ctx, until))}`,
        setLine(set)]), '']);
    }
    if (action === 'NOKEEP') {
      for (const set of selected) catalog.setSetKeep(set.bsKey, undefined);
      return ok([...channel, ...selected.flatMap(set => ['keep attributes for the backup are deleted', setLine(set)]), '']);
    }
    const status = action === 'AVAILABLE' ? 'AVAILABLE' : 'UNAVAILABLE';
    const pieces = selected.flatMap(set => set.pieces);
    return ok([...channel, ...changeAvailability(pieces.map(piece => pieceAvailability('backup piece', piece, context)), status, channelWidth(status, context)), '']);
  }
}
