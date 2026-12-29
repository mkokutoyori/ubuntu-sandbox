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

import { automaticChannelOpening } from '../core/channelAllocation';
import { dbUniqueNameOf } from '../core/databaseRole';
import { ORACLE_CONFIG, ORACLE_ERRORS, missingFileOsLines, oracleError } from '@/database/oracle/OracleConfig';
import { ok, err, type Result } from '../core/Result';
import { formatFailureTime, formatOracleDate, rmanNowMs, rmanWall, rmanWallDay } from '../core/pureUtils';
import { controlFileBody, parseControlFileImage } from '@/database/oracle/storage/ControlFileImage';
import { RMAN_ERRORS, rmanFailure, rmanInstanceDown, rmanMessage, rmanStackAfter } from '../core/RmanMessages';
import type { RmanError } from '../core/RmanError';
import { setValidationLines } from '../core/pieceValidation';
import { autobackupPathPattern } from '../core/formatSpec';
import { archivedLogLines, backupSetLines } from '../core/backupSetReport';
import { currentIncarnationScn } from '../core/archivedLogRange';
import type { IRmanCommand, RmanCommandContext } from './types';
import type { BackupSet } from '../catalog/types';
import { newestFirst } from '../catalog/completionOrder';

const MISSING_DIRECTORY_OS_LINES = missingFileOsLines(1);

const AUTOBACKUP_DAYS_SEARCHED = 7;
const DEFAULT_AUTOBACKUP_FORMAT = '%F';
const CONTROL_FILE_COPY = /^\[ORACLE (?:SNAPSHOT )?CONTROL FILE/;

interface AutobackupSearch {
  readonly lines: readonly string[];
  readonly piece: string | null;
}

function isMounted(cmdCtx: RmanCommandContext): boolean {
  const state = cmdCtx.ctx.getInstanceState?.() ?? 'OPEN';
  return state === 'MOUNT' || state === 'OPEN';
}

function searchedDbid(cmdCtx: RmanCommandContext): number | undefined {
  if (cmdCtx.setDbid?.value !== undefined) return cmdCtx.setDbid.value;
  if (isMounted(cmdCtx)) return cmdCtx.ctx.dbId.value;
  const cataloged = cmdCtx.recoveryCatalog?.locate();
  return cataloged?.ok === true ? cataloged.value.dbId : undefined;
}

function autobackupFormat(cmdCtx: RmanCommandContext): string {
  return cmdCtx.setAutobackupFormat?.value ?? (isMounted(cmdCtx) ? cmdCtx.config?.snapshot().controlfileAutobackupFormat : undefined) ?? DEFAULT_AUTOBACKUP_FORMAT;
}

function autobackupInRecoveryArea(cmdCtx: RmanCommandContext, clauses: string, channel: string): AutobackupSearch {
  const { ctx } = cmdCtx;
  const area = /\b(?:RECOVERY AREA|DB_RECOVERY_FILE_DEST) '([^']+)'/i.exec(clauses)?.[1] ?? ctx.getSpfileParam('db_recovery_file_dest') ?? '';
  if (area === '') return { lines: [], piece: null };
  const name = (/\bDB_(?:UNIQUE_)?NAME '([^']+)'/i.exec(clauses)?.[1] ?? ctx.getSpfileParam('db_unique_name') ?? ctx.getSpfileParam('db_name') ?? ctx.dbName).toUpperCase();
  const held = (ctx.vfs.listFilesRecursively?.(`${area.replace(/\/+$/, '')}/${name}/autobackup`) ?? []).filter(path => path.endsWith('.bkp')).sort();
  const piece = held.at(-1) ?? null;
  return {
    piece,
    lines: [
      `recovery area destination: ${area}`,
      `database name (or database unique name) used for search: ${name}`,
      `channel ${channel}: ${piece === null ? 'no AUTOBACKUPS found in the recovery area' : `AUTOBACKUP ${piece} found in the recovery area`}`,
    ],
  };
}

function autobackupByFormat(cmdCtx: RmanCommandContext, channel: string, found: string | null): AutobackupSearch {
  const { ctx } = cmdCtx;
  const dbid = searchedDbid(cmdCtx);
  const format = autobackupFormat(cmdCtx);
  if (dbid === undefined) return { lines: [`AUTOBACKUP search with format "${format}" not attempted because DBID was not set`], piece: found };
  const located = format.includes('/') ? format : `${ORACLE_CONFIG.DBS_DIR}/${format}`;
  const files = ctx.vfs.listFilesRecursively?.(located.slice(0, located.lastIndexOf('/'))) ?? [];
  const lines: string[] = [];
  const now = rmanNowMs(ctx);
  for (let back = 0; back < AUTOBACKUP_DAYS_SEARCHED; back++) {
    const day = rmanWall(ctx, now - back * 86_400_000);
    lines.push(`channel ${channel}: looking for AUTOBACKUP on day: ${rmanWallDay(day).replace(/-/g, '')}`);
    if (found !== null) return { lines, piece: found };
    const pattern = autobackupPathPattern(located, dbid, day);
    const newest = files.filter(path => pattern.test(path)).sort().at(-1);
    if (newest === undefined) continue;
    const piece = format.includes('/') ? newest : newest.slice(newest.lastIndexOf('/') + 1);
    return { lines: [...lines, `channel ${channel}: AUTOBACKUP found: ${piece}`], piece };
  }
  return { lines: [...lines, `channel ${channel}: no AUTOBACKUP in ${AUTOBACKUP_DAYS_SEARCHED} days found`], piece: null };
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
      ...automaticChannelOpening(cmdCtx.pool),
      '',
    ];
    const finished = [`Finished restore at ${formatOracleDate(rmanWall(ctx))}`, ''];
    const stack = (...messages: string[]): Result<string[], RmanError> => err(rmanStackAfter(started,
      rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'restore', formatFailureTime(rmanWall(ctx))), ...messages));
    const cataloged = state === 'NOMOUNT' && (cmdCtx.recoveryCatalog?.locate().ok ?? false);
    const repositoryReadable = state !== 'NOMOUNT' || cataloged;
    const holderSets = (): BackupSet[] => {
      const snapshot = cmdCtx.catalog.listAll();
      if (snapshot.ok === false) return [];
      return snapshot.value.sets
        .filter(set => (spfile ? set.type === 'SPFILE' || (set.type === 'CONTROLFILE' && set.spfileIncluded === true) : set.type === 'CONTROLFILE') && (cmdCtx.setDbid?.value === undefined || set.dbId.value === cmdCtx.setDbid.value))
        .sort(newestFirst);
    };
    const failure = (template: string, ...values: string[]): Result<string[], RmanError> => err({ ...rmanFailure(template, ...values), preamble: started });
    if (state === 'SHUTDOWN') return err(rmanInstanceDown(true));
    const until = /\bUNTIL\s+(?:SCN\s+(\d+)|RESTORE\s+POINT\s+(?:'([^']*)'|"([^"]*)"|([A-Za-z_][\w$#]*)))/i.exec(clauses);
    if (until !== null && !fromAutobackup) {
      const pointName = until[2] ?? until[3] ?? until[4]?.toUpperCase();
      if (pointName !== undefined && !(ctx.getRestorePoints?.() ?? []).some(point => point.name === pointName)) return stack(rmanMessage(RMAN_ERRORS.RMAN_06749, pointName));
      const resetScn = currentIncarnationScn(ctx);
      if (until[1] !== undefined && resetScn > 0 && Number(until[1]) <= resetScn) return stack(RMAN_ERRORS.RMAN_20208);
    }
    if (/\bPREVIEW\b/i.test(clauses)) {
      if (!repositoryReadable) return stack(rmanMessage(RMAN_ERRORS.RMAN_06563));
      const holder = holderSets()[0];
      if (holder === undefined) return spfile ? stack(RMAN_ERRORS.RMAN_06026_ABORT, RMAN_ERRORS.RMAN_06729) : failure(RMAN_ERRORS.RMAN_06172);
      const checkpoint = holder.pieces[0]?.checkpointScn.value ?? 0;
      const logs = spfile ? [] : (ctx.getArchivedLogs?.() ?? []).filter(log => log.nextScn > checkpoint).sort((a, b) => a.sequence - b.sequence);
      return ok([
        ...started, ...backupSetLines([holder], ctx),
        ...(logs.length > 0 ? archivedLogLines(logs, dbUniqueNameOf(ctx), ctx).slice(0, -1) : []),
        ...(spfile ? [] : [`recovery will be done up to SCN ${checkpoint}`, `Media recovery start SCN is ${checkpoint}`, `Recovery must be done beyond SCN ${checkpoint} to clear datafile fuzziness`]),
        ...finished]);
    }
    if (/\bVALIDATE\b/i.test(clauses)) {
      if (!repositoryReadable) return stack(rmanMessage(RMAN_ERRORS.RMAN_06563));
      const holders = holderSets();
      if (holders.length === 0) return spfile ? stack(RMAN_ERRORS.RMAN_06026_ABORT, RMAN_ERRORS.RMAN_06729) : failure(RMAN_ERRORS.RMAN_06172);
      const block = setValidationLines(ctx.vfs, holders[0], channel);
      if ('fault' in block) return err({ code: 'ERROR_STACK', message: block.fault, preamble: started });
      return ok([...started, block.starting, block.reading, ...block.closing, ...finished]);
    }
    if (spfile && to === undefined && ctx.spfileInUse?.() !== null) return stack(rmanMessage(RMAN_ERRORS.RMAN_06564));
    if (!spfile && to === undefined && (state === 'OPEN' || state === 'MOUNT')) return stack(rmanMessage(RMAN_ERRORS.RMAN_06496));
    const steps: string[] = [];
    let piece = fromPiece ?? '';
    let tag = '';
    const fromRepository = !fromAutobackup && fromPiece === undefined;
    if (fromRepository) {
      if (!repositoryReadable || (to === undefined && !cataloged)) return stack(rmanMessage(RMAN_ERRORS.RMAN_06563));
      const holder = holderSets()[0];
      if (holder === undefined) return spfile ? stack(RMAN_ERRORS.RMAN_06026_ABORT, RMAN_ERRORS.RMAN_06729) : stack(rmanMessage(RMAN_ERRORS.RMAN_06563));
      piece = holder.pieces[0]?.path ?? '';
      tag = holder.tag.label;
      steps.push(
        `channel ${channel}: starting datafile backup set restore`,
        `channel ${channel}: restoring ${spfile ? (toPfile ? 'SPFILE to PFILE' : 'SPFILE') : 'control file'}`,
        ...(to === undefined ? [] : [`output file name=${to}`]),
        `channel ${channel}: reading from backup piece ${piece}`);
    } else if (fromAutobackup) {
      const inArea = autobackupInRecoveryArea(cmdCtx, clauses, channel);
      if (inArea.lines.length === 0 && searchedDbid(cmdCtx) === undefined) return stack(RMAN_ERRORS.RMAN_06495);
      const byFormat = autobackupByFormat(cmdCtx, channel, inArea.piece);
      steps.push(...inArea.lines, ...byFormat.lines);
      if (byFormat.piece === null) {
        return err(rmanStackAfter([...started, ...steps, ''],
          rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'restore', formatFailureTime(rmanWall(ctx))), RMAN_ERRORS.RMAN_06172));
      }
      piece = byFormat.piece;
      steps.push(`channel ${channel}: restoring ${what} from AUTOBACKUP ${piece}`);
    }
    const source = piece.includes('/') ? piece : `${ORACLE_CONFIG.DBS_DIR}/${piece}`;
    const read = ctx.vfs.fileExists(source) ? ctx.vfs.readFile(source) : null;
    const text = read?.ok === true ? new TextDecoder().decode(read.value) : null;
    const image = parseControlFileImage(text);
    if (text === null || image === null || (spfile && image.spfile === undefined)) return stack(RMAN_ERRORS.RMAN_06172);
    const copied = !spfile && !fromRepository && CONTROL_FILE_COPY.test(text);
    if (fromPiece !== undefined && !copied) steps.push(`channel ${channel}: restoring ${spfile ? `spfile from AUTOBACKUP ${piece}` : what}`);
    const outputs: string[] = [];
    const destination = to ?? (spfile ? ctx.defaultSpfilePath?.() : undefined);
    if (destination !== undefined) {
      const written = ctx.vfs.writeFile(destination, new TextEncoder().encode(spfile ? image.spfile as string : controlFileBody(0, image)));
      if (written.ok === false) {
        const createFailure = spfile
          ? (toPfile ? [ORACLE_ERRORS.ORA_07391] : [ORACLE_ERRORS.ORA_32015, ORACLE_ERRORS.ORA_27040, ...MISSING_DIRECTORY_OS_LINES])
          : [oracleError(ORACLE_ERRORS.ORA_19504, destination), ORACLE_ERRORS.ORA_27040, ...MISSING_DIRECTORY_OS_LINES];
        return err(rmanStackAfter([...started, ...steps],
          rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'restore', formatFailureTime(rmanWall(ctx))),
          oracleError(ORACLE_ERRORS.ORA_19870, piece),
          ...createFailure));
      }
    } else {
      const restorer = cmdCtx.engine as unknown as { restoreControlFilesFromImage?(img: typeof image): number };
      restorer.restoreControlFilesFromImage?.(image);
      outputs.push(...(ctx.getControlFilePaths?.() ?? []).map(path => `output file name=${path}`));
    }
    if (fromRepository) {
      steps.push(`channel ${channel}: piece handle=${piece} tag=${tag}`, `channel ${channel}: restored backup piece 1`, `channel ${channel}: restore complete, elapsed time: 00:00:01`);
    } else if (copied) {
      steps.push(`channel ${channel}: copied control file copy`);
    } else if (spfile || fromAutobackup) {
      steps.push(`channel ${channel}: ${spfile ? 'SPFILE' : 'control file'} restore from AUTOBACKUP complete`);
    } else {
      steps.push(`channel ${channel}: restore complete, elapsed time: 00:00:01`);
    }
    return ok([...started, ...steps, ...outputs, ...finished]);
  }
}
