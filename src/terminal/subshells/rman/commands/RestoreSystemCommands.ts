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

import { ORACLE_CONFIG } from '@/database/oracle/OracleConfig';
import { ok, err, type Result } from '../core/Result';
import { formatFailureTime, formatOracleDate, rmanWall, rmanWallDay } from '../core/pureUtils';
import { controlFileBody, parseControlFileImage } from '@/database/oracle/storage/ControlFileImage';
import { RMAN_ERRORS, rmanFailure, rmanInstanceDown, rmanMessage, rmanStackAfter } from '../core/RmanMessages';
import type { RmanError } from '../core/RmanError';
import { setValidationLines } from '../core/pieceValidation';
import type { IRmanCommand, RmanCommandContext } from './types';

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
    s => s.type === 'CONTROLFILE' && s.autobackup === true && s.dbId.value === searchedDbid(cmdCtx),
  );
  const path = set?.pieces[0]?.path ?? '';
  return path && cmdCtx.ctx.vfs.fileExists(path) ? path : '';
}

export class RestoreSystemCommand implements IRmanCommand<string[]> {
  readonly name = 'RESTORE SYSTEM';
  constructor(private readonly kind: 'controlfile' | 'spfile') {}

  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    const { ctx } = cmdCtx;
    const clauses = args[0] ?? '';
    const to = /\bTO '([^']+)'/i.exec(clauses)?.[1];
    const fromAutobackup = /\bFROM AUTOBACKUP\b/i.test(clauses);
    const fromPiece = /\bFROM '([^']+)'/i.exec(clauses)?.[1];
    const state = ctx.getInstanceState?.();
    const spfile = this.kind === 'spfile';
    const what = spfile ? 'spfile' : 'control file';
    const channel = 'ORA_DISK_1';
    const started = [
      `Starting restore at ${formatOracleDate(rmanWall(ctx))}`,
      `allocated channel: ${channel}`,
      `channel ${channel}: SID=100 device type=DISK`,
      '',
    ];
    const finished = [`Finished restore at ${formatOracleDate(rmanWall(ctx))}`, ''];
    const stack = (message: string): Result<string[], RmanError> => err(rmanStackAfter(started,
      rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'restore', formatFailureTime(rmanWall(ctx))), message));
    const failure = (template: string, ...values: string[]): Result<string[], RmanError> => err({ ...rmanFailure(template, ...values), preamble: started });
    if (state === 'SHUTDOWN') return err(rmanInstanceDown(true));
    if (/\bVALIDATE\b/i.test(clauses)) {
      const snapshot = cmdCtx.catalog.listAll();
      if (snapshot.ok === false) return snapshot;
      const holders = snapshot.value.sets
        .filter(set => (spfile ? set.type === 'SPFILE' || (set.type === 'CONTROLFILE' && set.autobackup === true) : set.type === 'CONTROLFILE') && (cmdCtx.setDbid?.value === undefined || set.dbId.value === cmdCtx.setDbid.value))
        .sort((a, b) => b.completionTime - a.completionTime);
      if (holders.length === 0) return failure(RMAN_ERRORS.RMAN_06172);
      const block = setValidationLines(ctx.vfs, holders[0]);
      if ('fault' in block) return err({ code: 'ERROR_STACK', message: block.fault, preamble: started });
      return ok([...started, ...block.lines, ...finished]);
    }
    if (spfile && to === undefined) return stack(rmanMessage(RMAN_ERRORS.RMAN_06564));
    if (!spfile && to === undefined && (state === 'OPEN' || state === 'MOUNT')) return stack(rmanMessage(RMAN_ERRORS.RMAN_06496));
    if (!fromAutobackup && fromPiece === undefined) return stack(rmanMessage(RMAN_ERRORS.RMAN_06563));

    const steps: string[] = [];
    let piece = fromPiece ?? '';
    if (fromAutobackup) {
      piece = findAutobackupOnDisk(cmdCtx) || catalogAutobackup(cmdCtx);
      if (piece === '') return failure(RMAN_ERRORS.RMAN_06172);
      const handle = piece.startsWith(`${ORACLE_CONFIG.HOME}/dbs/`) ? piece.slice(piece.lastIndexOf('/') + 1) : piece;
      steps.push(
        `channel ${channel}: looking for AUTOBACKUP on day: ${rmanWallDay(rmanWall(ctx)).replace(/-/g, '')}`,
        `channel ${channel}: AUTOBACKUP found: ${handle}`,
        `channel ${channel}: restoring ${what} from AUTOBACKUP ${handle}`);
    } else {
      if (!ctx.vfs.fileExists(piece)) return failure(RMAN_ERRORS.RMAN_06004_RESTORE_PIECE, piece);
      steps.push(`channel ${channel}: restoring ${what} from '${piece}'`);
    }
    const read = ctx.vfs.readFile(piece);
    if (read.ok === false) return read;
    const image = parseControlFileImage(new TextDecoder().decode(read.value));
    if (image === null || (spfile && image.spfile === undefined)) return stack(rmanMessage(RMAN_ERRORS.RMAN_06172_PIECE, piece));
    const outputs: string[] = [];
    if (to !== undefined) {
      ctx.vfs.ensureDirectory?.(to.slice(0, to.lastIndexOf('/')));
      const written = ctx.vfs.writeFile(to, new TextEncoder().encode(spfile ? image.spfile as string : controlFileBody(0, image)));
      if (written.ok === false) return written;
    } else {
      const restorer = cmdCtx.engine as unknown as { restoreControlFilesFromImage?(img: typeof image): number };
      restorer.restoreControlFilesFromImage?.(image);
      ctx.markIncompleteRecovery?.();
      outputs.push(...(ctx.getControlFilePaths?.() ?? []).map(path => `output file name=${path}`));
    }
    steps.push(`channel ${channel}: ${spfile ? 'SPFILE' : 'control file'} restore ${fromAutobackup ? 'from AUTOBACKUP ' : ''}complete`);
    return ok([...started, ...steps, ...outputs, ...finished]);
  }
}
