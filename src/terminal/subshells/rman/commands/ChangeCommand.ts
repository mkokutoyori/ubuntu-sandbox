/**
 * ChangeCommand — mutates catalog rows without writing/reading the file.
 *
 *   CHANGE BACKUPSET <n> UNAVAILABLE
 *   CHANGE BACKUPSET <n> AVAILABLE
 *   CHANGE BACKUP TAG '<x>' DELETE
 */

import { ok, err, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { RMAN_ERRORS, rmanFailure, rmanMessage, rmanStack } from '../core/RmanMessages';
import { formatFailureTime, oracleStamp, rmanWall } from '../core/pureUtils';

export type ChangeAction = 'AVAILABLE' | 'UNAVAILABLE' | 'DELETE_BY_TAG';

export class ChangeCommand implements IRmanCommand<string[]> {
  readonly name = 'CHANGE';
  constructor(private readonly action: ChangeAction) {}

  execute(args: string[], { catalog, ctx }: RmanCommandContext): Result<string[], RmanError> {
    if (this.action === 'DELETE_BY_TAG') {
      const tag = (args[0] ?? '').toUpperCase();
      if (!tag) return err(rmanFailure(RMAN_ERRORS.RMAN_01009_CHANGE_TAG));
      const snap = catalog.listAll();
      if (snap.ok === false) return snap;
      const matches = snap.value.sets.filter(s => s.tag.label.toUpperCase() === tag);
      if (matches.length === 0) {
        return ok(['allocated channel: ORA_DISK_1', 'channel ORA_DISK_1: SID=100 device type=DISK', 'specification does not match any backup in the repository', '']);
      }
      for (const s of matches) {
        for (const p of s.pieces) ctx.vfs.deleteFile(p.path);
        catalog.deleteBackupSet(s.bsKey);
      }
      return ok([`deleted ${matches.length} backup set(s) with tag ${tag}`]);
    }

    const n = Number(args[0]);
    if (!Number.isFinite(n)) {
      return err(rmanFailure(RMAN_ERRORS.RMAN_01009_CHANGE_BACKUPSET));
    }
    const snapshot = catalog.listAll();
    if (snapshot.ok === false) return snapshot;
    const set = snapshot.value.sets.find(candidate => candidate.bsKey === n);
    const verb = this.action.toLowerCase();
    if (set === undefined) {
      return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, verb, formatFailureTime(rmanWall(ctx))), RMAN_ERRORS.RMAN_20215, RMAN_ERRORS.RMAN_06159));
    }
    const r = catalog.setSetStatus(n, this.action);
    if (!r.ok) return r as Result<string[], RmanError>;
    return ok([
      ...(this.action === 'AVAILABLE' ? ['allocated channel: ORA_DISK_1', 'channel ORA_DISK_1: SID=100 device type=DISK'] : []),
      ...set.pieces.flatMap(piece => [`changed backup piece ${verb}`, `backup piece handle=${piece.path} RECID=${piece.key.bpKey} STAMP=${oracleStamp(piece.completionTime)}`]),
      `Changed ${set.pieces.length} objects to ${this.action} status`,
      '',
    ]);
  }
}
