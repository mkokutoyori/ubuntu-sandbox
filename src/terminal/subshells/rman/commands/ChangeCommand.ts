/**
 * ChangeCommand — CHANGE {BACKUPSET k[,k] | BACKUP [TAG 't'] [OF ...] [COMPLETED BEFORE|AFTER ...]}
 * {UNAVAILABLE | AVAILABLE | NOKEEP | KEEP UNTIL TIME 't' | KEEP FOREVER}, measured on RMAN 23.26.4.
 * DELETE and UNCATALOG are the DeleteCommand's confirmation flow (see the dispatcher).
 */

import { KEPT_FOREVER } from '../catalog/keep';
import { recidOf } from '../catalog/recovery/CatalogedRepository';
import { ok, err, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { RMAN_ERRORS, rmanMessage, rmanStack, rmanStackAfter } from '../core/RmanMessages';
import { formatFailureTime, formatOracleDate, oracleStamp, rmanNowMs, rmanWall } from '../core/pureUtils';
import { parseRmanTime } from '../core/completedTime';
import { selectBackupSetsByFilter } from '../core/backupSelection';
import type { BackupSet } from '../catalog/types';
import { NO_BACKUP } from '../core/datafileCopyListing';

const CHANNEL = ['allocated channel: ORA_DISK_1', 'channel ORA_DISK_1: SID=100 device type=DISK'];

export class ChangeCommand implements IRmanCommand<string[]> {
  readonly name = 'CHANGE';

  execute(args: string[], { catalog, ctx, recoveryCatalog }: RmanCommandContext): Result<string[], RmanError> {
    const scope = args[0] ?? '';
    const action = (args[1] ?? '').toUpperCase().replace(/\s+/g, ' ');
    const snapshot = catalog.listAll();
    if (snapshot.ok === false) return snapshot;
    const catalogued = snapshot.value.sets.filter(set => set.type !== 'DATAFILECOPY' && set.type !== 'CONTROLFILECOPY');
    const verb = action === 'AVAILABLE' || action === 'UNAVAILABLE' ? action.toLowerCase() : 'keep';
    const withChannel = action !== 'UNAVAILABLE';
    const channel = withChannel ? CHANNEL : [];

    const pieceKeys = /^BACKUPPIECE\s+(\d+(?:\s*,\s*\d+)*)$/i.exec(scope)?.[1];
    if (pieceKeys !== undefined) {
      const wanted = pieceKeys.split(',').map(key => Number(key.trim()));
      const found = wanted.map(key => ({ key, piece: catalogued.flatMap(set => set.pieces).find(piece => piece.key.bpKey === key) }));
      const missing = found.find(entry => entry.piece === undefined);
      if (missing !== undefined) return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, action.toLowerCase(), formatFailureTime(rmanWall(ctx))), RMAN_ERRORS.RMAN_20260, RMAN_ERRORS.RMAN_06092));
      const status = action === 'AVAILABLE' ? 'AVAILABLE' : 'UNAVAILABLE';
      for (const set of catalogued) {
        const own = set.pieces.filter(piece => wanted.includes(piece.key.bpKey)).map(piece => piece.key.bpKey);
        if (own.length > 0) catalog.setSetStatus(set.bsKey, status, own);
      }
      const pieces = found.flatMap(entry => entry.piece ?? []);
      return ok([...channel, ...pieces.flatMap(piece => [`changed backup piece ${verb}`, `backup piece handle=${piece.path} RECID=${recidOf(piece)} STAMP=${oracleStamp(ctx, piece.completionTime)}`]), `Changed ${pieces.length} objects to ${status} status`, '']);
    }

    const keys = /^BACKUPSET\s+(\d+(?:\s*,\s*\d+)*)$/i.exec(scope)?.[1];
    let selected: BackupSet[];
    if (keys !== undefined) {
      const wanted = keys.split(',').map(key => Number(key.trim()));
      if (wanted.some(key => !catalogued.some(set => set.bsKey === key))) {
        return err(rmanStackAfter(channel, rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, verb, formatFailureTime(rmanWall(ctx))), RMAN_ERRORS.RMAN_20215, RMAN_ERRORS.RMAN_06159));
      }
      selected = wanted.flatMap(key => catalogued.find(set => set.bsKey === key) ?? []);
    } else {
      selected = selectBackupSetsByFilter(scope, catalogued, ctx);
    }
    if (selected.length === 0) return ok([...channel, NO_BACKUP, '']);

    if (action === 'KEEP FOREVER' && recoveryCatalog == null) {
      return err(rmanStackAfter(channel, rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'keep', formatFailureTime(rmanWall(ctx))), RMAN_ERRORS.RMAN_06522));
    }
    const setLine = (set: BackupSet): string => `backup set key=${set.bsKey} RECID=${set.recid ?? set.bsKey} STAMP=${oracleStamp(ctx, set.pieces[0]?.completionTime ?? set.completionTime)}`;
    if (action === 'KEEP FOREVER') {
      for (const set of selected) catalog.setSetKeep(set.bsKey, 'forever');
      return ok([...channel, ...selected.flatMap(set => ['keep attributes for the backup are changed', KEPT_FOREVER, setLine(set)]), '']);
    }
    const keepUntil = /^KEEP UNTIL TIME '([^']+)'$/i.exec(args[1] ?? '')?.[1];
    if (keepUntil !== undefined) {
      const until = parseRmanTime(keepUntil, rmanNowMs(ctx), ctx.hostZoneName?.());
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
      ...pieces.flatMap(piece => [`changed backup piece ${verb}`, `backup piece handle=${piece.path} RECID=${recidOf(piece)} STAMP=${oracleStamp(ctx, piece.completionTime)}`]),
      `Changed ${pieces.length} objects to ${status} status`,
      '',
    ]);
  }
}
