/**
 * RESTORE CONTROLFILE / SPFILE — recettes canoniques de DR.
 *
 *   RESTORE CONTROLFILE FROM AUTOBACKUP
 *   RESTORE CONTROLFILE FROM '<path>'
 *   RESTORE SPFILE FROM AUTOBACKUP
 *   RESTORE SPFILE TO '<path>'
 *
 * Pour restaurer le control file, l'instance doit être en NOMOUNT (pas
 * de control file → pas de chemin pour aller plus haut). On émet le
 * pipeline canonique JOB_STARTED / progress / JOB_COMPLETED pour qu'un
 * sub-shell le rende correctement.
 */

import { formatFailureTime, formatOracleDate, rmanWall, rmanWallDay } from '../core/pureUtils';

import { ok, err, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { parseControlFileImage } from '@/database/oracle/storage/ControlFileImage';
import { RMAN_ERRORS, rmanFailure, rmanMessage, rmanStack } from '../core/RmanMessages';

export type RestoreSystemTarget = 'CONTROLFILE_AUTOBACKUP' | 'CONTROLFILE_FROM' | 'SPFILE_AUTOBACKUP' | 'SPFILE_TO';

function searchedDbid(cmdCtx: RmanCommandContext): number {
  return cmdCtx.setDbid?.value ?? cmdCtx.ctx.dbId.value;
}

function autobackupPieceNamePattern(format: string, dbid: number): RegExp {
  const escaped = format.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%F/g, `c-${dbid}-\\d{8}-[0-9A-F]{2}`);
  return new RegExp(`^${escaped}$`);
}

function findAutobackupByFormat(cmdCtx: RmanCommandContext): string {
  const { ctx } = cmdCtx;
  const formats = [cmdCtx.setAutobackupFormat?.value, cmdCtx.config?.snapshot().controlfileAutobackupFormat]
    .filter((format): format is string => format !== undefined && format.includes('%F') && format.includes('/'));
  for (const format of formats) {
    const directory = format.slice(0, format.lastIndexOf('/'));
    const pattern = autobackupPieceNamePattern(format, searchedDbid(cmdCtx));
    const found = (ctx.vfs.listFilesRecursively?.(directory) ?? []).filter(path => pattern.test(path)).sort();
    if (found.length > 0) return found[found.length - 1];
  }
  return '';
}

function findAutobackupOnDisk(cmdCtx: RmanCommandContext): string {
  const { ctx } = cmdCtx;
  const byFormat = findAutobackupByFormat(cmdCtx);
  if (byFormat) return byFormat;
  if (searchedDbid(cmdCtx) !== ctx.dbId.value) return '';
  const dest = ctx.getSpfileParam('db_recovery_file_dest');
  if (!dest || !ctx.vfs.listFilesRecursively) return '';
  const root = `${dest.replace(/\/+$/, '')}/${ctx.dbName.toUpperCase()}/autobackup`;
  const candidates = ctx.vfs.listFilesRecursively(root).filter(p => p.endsWith('.bkp'));
  return candidates.sort().reverse()[0] ?? '';
}

function catalogAutobackup(cmdCtx: RmanCommandContext): string {
  const snap = cmdCtx.catalog.listAll();
  if (snap.ok === false) return '';
  const set = snap.value.sets.find(
    s => s.type === 'CONTROLFILE' && s.tag.label.toUpperCase() === 'AUTOBACKUP' && s.dbId.value === searchedDbid(cmdCtx),
  );
  const path = set?.pieces[0]?.path ?? '';
  return path && cmdCtx.ctx.vfs.fileExists(path) ? path : '';
}

function writeControlFilesFrom(
  cmdCtx: RmanCommandContext,
  piecePath: string,
): Result<void, RmanError> {
  const read = cmdCtx.ctx.vfs.readFile(piecePath);
  if (read.ok === false) return read;
  const image = parseControlFileImage(new TextDecoder().decode(read.value));
  if (!image) {
    return err(rmanFailure(RMAN_ERRORS.RMAN_06172_PIECE, piecePath));
  }
  const restorer = cmdCtx.engine as unknown as {
    restoreControlFilesFromImage?(img: typeof image): number;
  };
  restorer.restoreControlFilesFromImage?.(image);
  cmdCtx.ctx.markIncompleteRecovery?.();
  return ok(undefined);
}

export class RestoreSystemCommand implements IRmanCommand<string[]> {
  readonly name = 'RESTORE SYSTEM';
  constructor(private readonly target: RestoreSystemTarget) {}

  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    const { ctx, catalog, engine } = cmdCtx;
    const inst = ctx.getInstanceState?.();
    const toClauseRequired = this.target === 'SPFILE_AUTOBACKUP'
      ? inst === 'OPEN' ? RMAN_ERRORS.RMAN_06564 : undefined
      : this.target !== 'SPFILE_TO' && (inst === 'OPEN' || inst === 'MOUNT') ? RMAN_ERRORS.RMAN_06496 : undefined;
    if (toClauseRequired !== undefined) {
      return err(rmanStack(
        rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'restore', formatFailureTime(rmanWall(ctx))),
        rmanMessage(toClauseRequired)));
    }

    let autobackupPath = '';
    if (this.target === 'CONTROLFILE_AUTOBACKUP' || this.target === 'SPFILE_AUTOBACKUP') {
      autobackupPath = findAutobackupOnDisk(cmdCtx) || catalogAutobackup(cmdCtx);
      if (!autobackupPath) {
        return err(rmanFailure(RMAN_ERRORS.RMAN_06172));
      }
    }

    if (this.target === 'CONTROLFILE_AUTOBACKUP') {
      const written = writeControlFilesFrom(cmdCtx, autobackupPath);
      if (written.ok === false) return written;
      return ok([
        '',
        `Starting restore at ${formatOracleDate(rmanWall(ctx))}`,
        'allocated channel: ORA_DISK_1',
        'channel ORA_DISK_1: SID=100 device type=DISK',
        '',
        'channel ORA_DISK_1: looking for AUTOBACKUP on day: ' + rmanWallDay(rmanWall(ctx)).replace(/-/g, ''),
        `channel ORA_DISK_1: AUTOBACKUP found: ${autobackupPath}`,
        `channel ORA_DISK_1: restoring control file from AUTOBACKUP ${autobackupPath}`,
        'channel ORA_DISK_1: control file restore from AUTOBACKUP complete',
        `output file name=${ctx.getControlFilePath?.() ?? '/u01/oradata/' + ctx.dbName + '/control01.ctl'}`,
        `Finished restore at ${formatOracleDate(rmanWall(ctx))}`,
        '',
      ]);
    }
    if (this.target === 'CONTROLFILE_FROM') {
      const path = (args[0] ?? '').replace(/^'|'$/g, '');
      if (!path) return err(rmanFailure(RMAN_ERRORS.RMAN_01009_RESTORE_CONTROLFILE_PATH));
      if (!ctx.vfs.fileExists(path)) {
        return err(rmanFailure(RMAN_ERRORS.RMAN_06004_RESTORE_PIECE, path));
      }
      const written = writeControlFilesFrom(cmdCtx, path);
      if (written.ok === false) return written;
      return ok([
        '',
        `Starting restore at ${formatOracleDate(rmanWall(ctx))}`,
        'allocated channel: ORA_DISK_1',
        `channel ORA_DISK_1: restoring control file from '${path}'`,
        'channel ORA_DISK_1: control file restore complete',
        `Finished restore at ${formatOracleDate(rmanWall(ctx))}`,
        '',
      ]);
    }
    if (this.target === 'SPFILE_AUTOBACKUP') {
      return ok([
        '',
        `Starting restore at ${formatOracleDate(rmanWall(ctx))}`,
        'allocated channel: ORA_DISK_1',
        `channel ORA_DISK_1: looking for AUTOBACKUP on day: ${rmanWallDay(rmanWall(ctx)).replace(/-/g, '')}`,
        `channel ORA_DISK_1: AUTOBACKUP found: c-${searchedDbid(cmdCtx)}-${rmanWallDay(rmanWall(ctx))}-00`,
        'channel ORA_DISK_1: restoring SPFILE from AUTOBACKUP',
        'channel ORA_DISK_1: SPFILE restore complete',
        `Finished restore at ${formatOracleDate(rmanWall(ctx))}`,
        '',
      ]);
    }
    if (this.target === 'SPFILE_TO') {
      const path = (args[0] ?? '').replace(/^'|'$/g, '');
      return ok([
        '',
        `Starting restore at ${formatOracleDate(rmanWall(ctx))}`,
        `channel ORA_DISK_1: SPFILE restored to ${path || '/u01/oradata/spfile.ora'}`,
        `Finished restore at ${formatOracleDate(rmanWall(ctx))}`,
        '',
      ]);
    }
    return ok([]);
  }
}
