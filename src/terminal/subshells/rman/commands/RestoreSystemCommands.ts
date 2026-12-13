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

import { ORACLE_CONFIG, ORACLE_ERRORS, oracleError } from '@/database/oracle/OracleConfig';
import { ok, err, type Result } from '../core/Result';
import { formatFailureTime, formatOracleDate, rmanWall, rmanWallDay } from '../core/pureUtils';
import { controlFileBody, parseControlFileImage } from '@/database/oracle/storage/ControlFileImage';
import { RMAN_ERRORS, rmanFailure, rmanInstanceDown, rmanMessage, rmanStackAfter } from '../core/RmanMessages';
import type { RmanError } from '../core/RmanError';
import { setValidationLines } from '../core/pieceValidation';
import { archivedLogLines, backupSetLines } from '../core/backupSetReport';
import type { IRmanCommand, RmanCommandContext } from './types';
import type { BackupSet } from '../catalog/types';

const MISSING_DIRECTORY_OS_LINES = ['Linux-x86_64 Error: 2: No such file or directory', 'Additional information: 1'];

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
    const target = /\bTO (PFILE )?'([^']+)'/i.exec(clauses);
    const to = target?.[2];
    const toPfile = target?.[1] !== undefined;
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
    const stack = (...messages: string[]): Result<string[], RmanError> => err(rmanStackAfter(started,
      rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'restore', formatFailureTime(rmanWall(ctx))), ...messages));
    const repositoryReadable = state !== 'NOMOUNT';
    const holderSets = (): BackupSet[] => {
      const snapshot = cmdCtx.catalog.listAll();
      if (snapshot.ok === false) return [];
      return snapshot.value.sets
        .filter(set => (spfile ? set.type === 'SPFILE' || (set.type === 'CONTROLFILE' && set.spfileIncluded === true) : set.type === 'CONTROLFILE') && (cmdCtx.setDbid?.value === undefined || set.dbId.value === cmdCtx.setDbid.value))
        .sort((a, b) => b.completionTime - a.completionTime);
    };
    const failure = (template: string, ...values: string[]): Result<string[], RmanError> => err({ ...rmanFailure(template, ...values), preamble: started });
    if (state === 'SHUTDOWN') return err(rmanInstanceDown(true));
    const until = /\bUNTIL\s+(?:SCN\s+(\d+)|RESTORE\s+POINT\s+(?:'([^']*)'|"([^"]*)"|([A-Za-z_][\w$#]*)))/i.exec(clauses);
    if (until !== null && !fromAutobackup) {
      const pointName = until[2] ?? until[3] ?? until[4]?.toUpperCase();
      if (pointName !== undefined && !(ctx.getRestorePoints?.() ?? []).some(point => point.name === pointName)) return stack(rmanMessage(RMAN_ERRORS.RMAN_06749, pointName));
      const resetScn = ctx.getIncarnations?.().find(incarnation => incarnation.status === 'CURRENT')?.resetScn;
      if (until[1] !== undefined && resetScn !== undefined && Number(until[1]) <= resetScn) return stack(RMAN_ERRORS.RMAN_20208);
    }
    if (/\bPREVIEW\b/i.test(clauses)) {
      if (!repositoryReadable) return stack(rmanMessage(RMAN_ERRORS.RMAN_06563));
      const holder = holderSets()[0];
      if (holder === undefined) return spfile ? stack(RMAN_ERRORS.RMAN_06026_ABORT, RMAN_ERRORS.RMAN_06729) : failure(RMAN_ERRORS.RMAN_06172);
      const checkpoint = holder.pieces[0]?.checkpointScn.value ?? 0;
      const logs = spfile ? [] : (ctx.getArchivedLogs?.() ?? []).filter(log => log.nextScn > checkpoint).sort((a, b) => a.sequence - b.sequence);
      return ok([
        ...started, ...backupSetLines([holder], ctx),
        ...(logs.length > 0 ? archivedLogLines(logs, ctx.dbName, ctx).slice(0, -1) : []),
        ...(spfile ? [] : [`recovery will be done up to SCN ${checkpoint}`, `Media recovery start SCN is ${checkpoint}`, `Recovery must be done beyond SCN ${checkpoint} to clear datafile fuzziness`]),
        ...finished]);
    }
    if (/\bVALIDATE\b/i.test(clauses)) {
      if (!repositoryReadable) return stack(rmanMessage(RMAN_ERRORS.RMAN_06563));
      const holders = holderSets();
      if (holders.length === 0) return spfile ? stack(RMAN_ERRORS.RMAN_06026_ABORT, RMAN_ERRORS.RMAN_06729) : failure(RMAN_ERRORS.RMAN_06172);
      const block = setValidationLines(ctx.vfs, holders[0]);
      if ('fault' in block) return err({ code: 'ERROR_STACK', message: block.fault, preamble: started });
      return ok([...started, ...block.lines, ...finished]);
    }
    if (spfile && to === undefined) return stack(rmanMessage(RMAN_ERRORS.RMAN_06564));
    if (!spfile && to === undefined && (state === 'OPEN' || state === 'MOUNT')) return stack(rmanMessage(RMAN_ERRORS.RMAN_06496));
    const steps: string[] = [];
    let piece = fromPiece ?? '';
    let tag = '';
    const fromRepository = !fromAutobackup && fromPiece === undefined;
    if (fromRepository) {
      if (!repositoryReadable || to === undefined) return stack(rmanMessage(RMAN_ERRORS.RMAN_06563));
      const holder = holderSets()[0];
      if (holder === undefined) return spfile ? stack(RMAN_ERRORS.RMAN_06026_ABORT, RMAN_ERRORS.RMAN_06729) : stack(rmanMessage(RMAN_ERRORS.RMAN_06563));
      piece = holder.pieces[0]?.path ?? '';
      tag = holder.tag.label;
      steps.push(
        `channel ${channel}: starting datafile backup set restore`,
        `channel ${channel}: restoring ${spfile ? (toPfile ? 'SPFILE to PFILE' : 'SPFILE') : 'control file'}`,
        `output file name=${to}`,
        `channel ${channel}: reading from backup piece ${piece}`);
    } else if (fromAutobackup) {
      piece = findAutobackupOnDisk(cmdCtx) || catalogAutobackup(cmdCtx);
      if (piece === '') {
        const wall = rmanWall(ctx);
        const days = Array.from({ length: 7 }, (_, back) => rmanWallDay(new Date(wall.getTime() - back * 86_400_000)).replace(/-/g, ''));
        return err(rmanStackAfter([...started, ...days.map(day => `channel ORA_DISK_1: looking for AUTOBACKUP on day: ${day}`), 'channel ORA_DISK_1: no AUTOBACKUP in 7 days found'],
          rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'restore', formatFailureTime(rmanWall(ctx))), RMAN_ERRORS.RMAN_06172));
      }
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
      const written = ctx.vfs.writeFile(to, new TextEncoder().encode(spfile ? image.spfile as string : controlFileBody(0, image)));
      if (written.ok === false) {
        const createFailure = spfile
          ? (toPfile ? [ORACLE_ERRORS.ORA_07391] : [ORACLE_ERRORS.ORA_32015, ORACLE_ERRORS.ORA_27040, ...MISSING_DIRECTORY_OS_LINES])
          : [oracleError(ORACLE_ERRORS.ORA_19504, to), ORACLE_ERRORS.ORA_27040, ...MISSING_DIRECTORY_OS_LINES];
        return err(rmanStackAfter([...started, ...steps],
          rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'restore', formatFailureTime(rmanWall(ctx))),
          oracleError(ORACLE_ERRORS.ORA_19870, `while restoring backup piece ${piece}`),
          ...createFailure));
      }
    } else {
      const restorer = cmdCtx.engine as unknown as { restoreControlFilesFromImage?(img: typeof image): number };
      restorer.restoreControlFilesFromImage?.(image);
      ctx.markIncompleteRecovery?.();
      outputs.push(...(ctx.getControlFilePaths?.() ?? []).map(path => `output file name=${path}`));
    }
    if (fromRepository) {
      steps.push(`channel ${channel}: piece handle=${piece} tag=${tag}`, `channel ${channel}: restored backup piece 1`, `channel ${channel}: restore complete, elapsed time: 00:00:01`);
    } else {
      steps.push(`channel ${channel}: ${spfile ? 'SPFILE' : 'control file'} restore ${fromAutobackup ? 'from AUTOBACKUP ' : ''}complete`);
    }
    return ok([...started, ...steps, ...outputs, ...finished]);
  }
}
