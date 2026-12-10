/**
 * ChangeCommand — CHANGE {BACKUPSET k[,k] | BACKUP [TAG 't'] [OF ...] [COMPLETED BEFORE|AFTER ...]}
 * {UNAVAILABLE | AVAILABLE | NOKEEP | KEEP UNTIL TIME 't' | KEEP FOREVER}, measured on RMAN 23.26.4.
 * DELETE and UNCATALOG are the DeleteCommand's confirmation flow (see the dispatcher).
 */

import { ok, err, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { RMAN_ERRORS, rmanMessage, rmanStack, rmanStackAfter } from '../core/RmanMessages';
import { formatFailureTime, formatOracleDate, oracleStamp, rmanNowMs, rmanWall } from '../core/pureUtils';
import { completedWithin, parseCompletedClause, parseRmanTime } from '../core/completedTime';
import { backsUp } from './ListBackupCommand';
import type { BackupSet } from '../catalog/types';

const NO_MATCHING_BACKUP = 'specification does not match any backup in the repository';
const CHANNEL = ['allocated channel: ORA_DISK_1', 'channel ORA_DISK_1: SID=100 device type=DISK'];

export class ChangeCommand implements IRmanCommand<string[]> {
  readonly name = 'CHANGE';

  execute(args: string[], { catalog, ctx }: RmanCommandContext): Result<string[], RmanError> {
    const scope = args[0] ?? '';
    const action = (args[1] ?? '').toUpperCase().replace(/\s+/g, ' ');
    const snapshot = catalog.listAll();
    if (snapshot.ok === false) return snapshot;
    const catalogued = snapshot.value.sets.filter(set => set.type !== 'DATAFILECOPY' && set.type !== 'CONTROLFILECOPY');
    const verb = action === 'AVAILABLE' || action === 'UNAVAILABLE' ? action.toLowerCase() : 'keep';
    const withChannel = action !== 'UNAVAILABLE';
    const channel = withChannel ? CHANNEL : [];

    const keys = /^BACKUPSET\s+(\d+(?:\s*,\s*\d+)*)$/i.exec(scope)?.[1];
    let selected: BackupSet[];
    if (keys !== undefined) {
      const wanted = keys.split(',').map(key => Number(key.trim()));
      if (wanted.some(key => !catalogued.some(set => set.bsKey === key))) {
        return err(rmanStackAfter(channel, rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, verb, formatFailureTime(rmanWall(ctx))), RMAN_ERRORS.RMAN_20215, RMAN_ERRORS.RMAN_06159));
      }
      selected = wanted.flatMap(key => catalogued.find(set => set.bsKey === key) ?? []);
    } else {
      const tag = /\bTAG '([^']+)'/i.exec(scope)?.[1]?.toUpperCase();
      const of = /\bOF (DATABASE|TABLESPACE \S+|DATAFILE \d+)/i.exec(scope)?.[1];
      const completed = /\bCOMPLETED (?:BEFORE|AFTER|BETWEEN) .+$/i.exec(scope)?.[0];
      const window = completed === undefined ? null : parseCompletedClause(completed, rmanNowMs(ctx));
      const tablespaceFiles = new Set(ctx.getDatafiles().filter(file => of !== undefined && file.tablespace.toUpperCase() === of.replace(/^TABLESPACE\s+/i, '').toUpperCase()).map(file => file.fileNo));
      selected = catalogued.filter(set =>
        (tag === undefined || set.tag.label.toUpperCase() === tag)
        && (of === undefined || backsUp(set, of.toUpperCase(), tablespaceFiles))
        && (window === null || completedWithin(window, set.completionTime)));
    }
    if (selected.length === 0) return ok([...channel, NO_MATCHING_BACKUP, '']);

    if (action === 'KEEP FOREVER') {
      return err(rmanStackAfter(channel, rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'keep', formatFailureTime(rmanWall(ctx))), RMAN_ERRORS.RMAN_06522));
    }
    const setLine = (set: BackupSet): string => `backup set key=${set.bsKey} RECID=${set.bsKey} STAMP=${oracleStamp(set.pieces[0]?.completionTime ?? set.completionTime)}`;
    const keepUntil = /^KEEP UNTIL TIME '([^']+)'$/i.exec(args[1] ?? '')?.[1];
    if (keepUntil !== undefined) {
      const until = parseRmanTime(keepUntil, rmanNowMs(ctx));
      if (until === null) return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'keep', formatFailureTime(rmanWall(ctx))), rmanMessage(RMAN_ERRORS.RMAN_01009_SET_UNTIL_TIME)));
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
    for (const set of selected) catalog.setSetStatus(set.bsKey, status);
    const pieces = selected.flatMap(set => set.pieces);
    return ok([
      ...channel,
      ...pieces.flatMap(piece => [`changed backup piece ${verb}`, `backup piece handle=${piece.path} RECID=${piece.key.bpKey} STAMP=${oracleStamp(piece.completionTime)}`]),
      `Changed ${pieces.length} objects to ${status} status`,
      '',
    ]);
  }
}
