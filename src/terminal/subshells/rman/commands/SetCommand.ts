/**
 * SetCommand — Oracle's "SET" verb inside a RUN block.
 *
 * Modes:
 *   - 'NEWNAME'     SET NEWNAME FOR DATAFILE <n> TO '<path>'
 *   - 'UNTIL'       SET UNTIL SCN <n> | TIME '<date>' | SEQUENCE <n> [THREAD <t>]
 *   - 'MAXCORRUPT'  SET MAXCORRUPT FOR DATAFILE <n> TO <m>
 *   - 'DBID'        SET DBID <n>
 *   - 'AUTOBACKUP_FORMAT'  SET CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '<format with %F>'
 *
 * The first stores rename targets in cmdCtx.setNewname; the two UNTIL
 * forms write into cmdCtx.setUntil so later RESTORE/RECOVER calls inside
 * the same RUN block inherit the PITR cutoff without repeating it.
 */

import { databaseIdentity } from './RecoveryCatalogCommands';
import { ok, err, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { RMAN_ERRORS, rmanFailure, rmanMessage, rmanStackAfter } from '../core/RmanMessages';
import { formatFailureTime, rmanWall } from '../core/pureUtils';
import { compressionAlgorithmRefusal } from '../core/compressionAlgorithms';
import { SET_ARCHIVELOG_DESTINATION_LINE, SET_BACKUP_COPIES_LINE, SET_COMPRESSION_LINE, SET_ENCRYPTION_LINE, SET_MAX_CORRUPT_LINE } from '../core/repositoryNotice';
import { parseUntilClause } from './untilClause';

export type SetMode = 'NEWNAME' | 'NEWNAME_TABLESPACE' | 'NEWNAME_DATABASE' | 'UNTIL' | 'UNTIL_RESTORE_POINT' | 'MAXCORRUPT' | 'DBID' | 'AUTOBACKUP_FORMAT' | 'COMMAND_ID' | 'ECHO' | 'NUMWIDTH' | 'BACKUP_COPIES' | 'COMPRESSION' | 'ARCHIVELOG_DESTINATION' | 'AUTOLOCATE' | 'NOCFAU' | 'ENCRYPTION' | 'DECRYPTION';

function newnameFromFormat(format: string, file: { fileNo: number; path: string }): string {
  return format.replace(/%b/g, file.path.slice(file.path.lastIndexOf('/') + 1)).replace(/%f/g, String(file.fileNo));
}

export class SetCommand implements IRmanCommand<string[]> {
  readonly name = 'SET';
  constructor(private readonly mode: SetMode = 'NEWNAME') {}

  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    if (this.mode === 'COMMAND_ID') {
      cmdCtx.setCommandId?.(args[0] || args[1] || '');
      return ok(['executing command: SET COMMAND ID']);
    }
    if (this.mode === 'ECHO') {
      const on = /^ON$/i.test((args[0] ?? '').trim());
      if (cmdCtx.setEcho) cmdCtx.setEcho.value = on;
      return ok([`echo set ${on ? 'on' : 'off'}`]);
    }
    if (this.mode === 'NUMWIDTH') {
      if (cmdCtx.setNumberWidth) cmdCtx.setNumberWidth.value = Number(args[0]);
      return ok(['executing command: SET NUMWIDTH']);
    }
    if (this.mode === 'BACKUP_COPIES') {
      if (cmdCtx.setBackupCopies) cmdCtx.setBackupCopies.value = Number(args[0]);
      return ok([SET_BACKUP_COPIES_LINE]);
    }
    if (this.mode === 'COMPRESSION') {
      const [algorithm, release] = args.map(arg => arg?.replace(/^['"]|['"]$/g, ''));
      const refusal = compressionAlgorithmRefusal(algorithm, release);
      if (refusal !== null) {
        return err(rmanStackAfter([SET_COMPRESSION_LINE], rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'set', formatFailureTime(rmanWall(cmdCtx.ctx))), refusal));
      }
      if (cmdCtx.setCompressionAlgorithm) cmdCtx.setCompressionAlgorithm.value = algorithm.toUpperCase();
      return ok([SET_COMPRESSION_LINE]);
    }
    if (this.mode === 'ARCHIVELOG_DESTINATION') return ok([SET_ARCHIVELOG_DESTINATION_LINE]);
    if (this.mode === 'AUTOLOCATE') return ok(['executing command: SET autolocate']);
    if (this.mode === 'ENCRYPTION') return ok([SET_ENCRYPTION_LINE]);
    if (this.mode === 'DECRYPTION') return ok(['executing command: SET decryption']);
    if (this.mode === 'NOCFAU') return ok(['executing command: SET NOCFAU']);
    if (this.mode === 'UNTIL_RESTORE_POINT') {
      const bound = parseUntilClause(`UNTIL RESTORE POINT ${args[0] ?? ''}`, cmdCtx.ctx);
      if (bound.ok === false || bound.value === null) return err(rmanFailure(RMAN_ERRORS.RMAN_01009_SET_UNTIL_SCN));
      const u = cmdCtx.setUntil;
      if (u) { u.untilTime = undefined; u.untilScn = undefined; u.untilRestorePoint = bound.value.untilRestorePoint; }
      return ok(['executing command: SET until clause']);
    }
    if (this.mode === 'UNTIL') {
      const kind = (args[0] ?? '').toUpperCase();
      const bound = parseUntilClause(`UNTIL ${kind} ${args[1] ?? ''}`, cmdCtx.ctx);
      if (bound.ok === false || bound.value === null) {
        return err(rmanFailure(kind === 'TIME' ? RMAN_ERRORS.RMAN_01009_SET_UNTIL_TIME : RMAN_ERRORS.RMAN_01009_SET_UNTIL_SCN));
      }
      const u = cmdCtx.setUntil;
      if (u) { u.untilTime = bound.value.untilTime; u.untilScn = bound.value.untilScn; u.untilRestorePoint = undefined; }
      return ok(['executing command: SET until clause']);
    }
    if (this.mode === 'DBID') {
      const value = Number(args[0]);
      if (!Number.isInteger(value) || value <= 0) {
        return err(rmanFailure(RMAN_ERRORS.RMAN_01009_SET_DBID));
      }
      if (cmdCtx.targetConnected !== false && (cmdCtx.ctx.getInstanceState?.() === 'MOUNT' || cmdCtx.ctx.getInstanceState?.() === 'OPEN')) {
        return err(rmanStackAfter(['executing command: SET DBID'],
          rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'set', formatFailureTime(rmanWall(cmdCtx.ctx))), RMAN_ERRORS.RMAN_06188));
      }
      if (cmdCtx.setDbid) cmdCtx.setDbid.value = value;
      const cataloged = cmdCtx.recoveryCatalog?.databaseWithId(value);
      return ok(['executing command: SET DBID', ...(cataloged === undefined ? [] : [databaseIdentity(cataloged.name, value)])]);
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
      return ok([SET_MAX_CORRUPT_LINE]);
    }
    if (this.mode === 'NEWNAME_TABLESPACE' || this.mode === 'NEWNAME_DATABASE') {
      const tablespace = this.mode === 'NEWNAME_TABLESPACE' ? (args[0] ?? '').toUpperCase() : undefined;
      const format = ((this.mode === 'NEWNAME_TABLESPACE' ? args[1] : args[0]) ?? '').replace(/^'|'$/g, '');
      const files = cmdCtx.ctx.getDatafiles().filter(file => tablespace === undefined || file.tablespace.toUpperCase() === tablespace);
      for (const file of files) cmdCtx.setNewname?.set(file.fileNo, newnameFromFormat(format, file));
      return ok(['executing command: SET NEWNAME']);
    }
    // 'NEWNAME'
    const n = Number(args[0]);
    const target = args[1] ?? '';
    if (!Number.isFinite(n) || !target) {
      return err(rmanFailure(RMAN_ERRORS.RMAN_01009_SET_NEWNAME));
    }
    cmdCtx.setNewname?.set(n, target.replace(/^'|'$/g, ''));
    return ok(['executing command: SET NEWNAME']);
  }
}
