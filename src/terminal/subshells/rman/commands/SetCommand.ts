/**
 * SetCommand — Oracle's "SET" verb inside a RUN block.
 *
 * Modes:
 *   - 'NEWNAME'     SET NEWNAME FOR DATAFILE <n> TO '<path>'
 *   - 'UNTIL_TIME'  SET UNTIL TIME '<date>'
 *   - 'UNTIL_SCN'   SET UNTIL SCN  <n>
 *   - 'MAXCORRUPT'  SET MAXCORRUPT FOR DATAFILE <n> TO <m>
 *   - 'DBID'        SET DBID <n>
 *   - 'AUTOBACKUP_FORMAT'  SET CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '<format with %F>'
 *
 * The first stores rename targets in cmdCtx.setNewname; the two UNTIL
 * forms write into cmdCtx.setUntil so later RESTORE/RECOVER calls inside
 * the same RUN block inherit the PITR cutoff without repeating it.
 */

import { ok, err, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { RMAN_ERRORS, rmanFailure } from '../core/RmanMessages';

export type SetMode = 'NEWNAME' | 'UNTIL_TIME' | 'UNTIL_SCN' | 'MAXCORRUPT' | 'DBID' | 'AUTOBACKUP_FORMAT' | 'COMMAND_ID' | 'ECHO';

export class SetCommand implements IRmanCommand<string[]> {
  readonly name = 'SET';
  constructor(private readonly mode: SetMode = 'NEWNAME') {}

  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    if (this.mode === 'COMMAND_ID') return ok(['executing command: SET COMMAND ID']);
    if (this.mode === 'ECHO') {
      const on = /^ON$/i.test((args[0] ?? '').trim());
      if (cmdCtx.setEcho) cmdCtx.setEcho.value = on;
      return ok([`echo set ${on ? 'on' : 'off'}`]);
    }
    if (this.mode === 'UNTIL_TIME') {
      const raw = (args[0] ?? '').replace(/^'|'$/g, '').trim();
      if (!raw) return err(rmanFailure(RMAN_ERRORS.RMAN_01009_SET_UNTIL_TIME));
      const u = cmdCtx.setUntil;
      if (u) { u.untilTime = raw; u.untilScn = undefined; }
      return ok([`executing command: SET until clause`]);
    }
    if (this.mode === 'UNTIL_SCN') {
      const n = Number(args[0]);
      if (!Number.isFinite(n)) return err(rmanFailure(RMAN_ERRORS.RMAN_01009_SET_UNTIL_SCN));
      const u = cmdCtx.setUntil;
      if (u) { u.untilScn = n; u.untilTime = undefined; }
      return ok([`executing command: SET until clause`]);
    }
    if (this.mode === 'DBID') {
      const value = Number(args[0]);
      if (!Number.isInteger(value) || value <= 0) {
        return err(rmanFailure(RMAN_ERRORS.RMAN_01009_SET_DBID));
      }
      if (cmdCtx.setDbid) cmdCtx.setDbid.value = value;
      return ok(['executing command: SET DBID']);
    }
    if (this.mode === 'AUTOBACKUP_FORMAT') {
      const format = (args[0] ?? '').replace(/^'|'$/g, '');
      if (!format.includes('%F')) {
        return err(rmanFailure(RMAN_ERRORS.RMAN_01009_SET_AUTOBACKUP_FORMAT));
      }
      if (cmdCtx.setAutobackupFormat) cmdCtx.setAutobackupFormat.value = format;
      return ok(['executing command: SET CONTROLFILE AUTOBACKUP FORMAT']);
    }
    if (this.mode === 'MAXCORRUPT') {
      const fichier = Number(args[0]);
      const limite  = Number(args[1]);
      if (!Number.isFinite(fichier) || !Number.isFinite(limite)) {
        return err(rmanFailure(RMAN_ERRORS.RMAN_01009_SET_MAXCORRUPT));
      }
      cmdCtx.setMaxCorrupt?.set(fichier, limite);
      return ok(['executing command: SET MAXCORRUPT']);
    }
    // 'NEWNAME'
    const n = Number(args[0]);
    const target = args[1] ?? '';
    if (!Number.isFinite(n) || !target) {
      return err(rmanFailure(RMAN_ERRORS.RMAN_01009_SET_NEWNAME));
    }
    cmdCtx.setNewname?.set(n, target.replace(/^'|'$/g, ''));
    return ok([`new name for datafile ${n}: ${target}`]);
  }
}
