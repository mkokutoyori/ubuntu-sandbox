/**
 * CatalogCommand — faire connaitre au repertoire RMAN un fichier deja
 * present sur le disque.
 *
 *   CATALOG BACKUPPIECE  '<chemin>'
 *   CATALOG DATAFILECOPY '<chemin>'
 *   CATALOG ARCHIVELOG   '<chemin>'
 *   CATALOG START WITH   '<prefixe>' [NOPROMPT]
 *   CATALOG RECOVERY AREA [NOPROMPT]
 */

import { recidOf } from '../catalog/recovery/CatalogedRepository';
import { archivedLogStamp, formatFailureTime, oracleStamp, rmanNowMs, rmanWall } from '../core/pureUtils';
import type { BackupSet } from '../catalog/types';
import type { IRmanCatalogRepository } from '../catalog/IRmanCatalogRepository';

import { ok, err, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';

type Repository = Pick<RmanCommandContext, 'ctx' | 'catalog'>;
import type { DeletionPreview } from './DeleteCommand';
import { BackupSetFactory } from '../catalog/BackupSetFactory';
import { Scn } from '../values/Scn';
import { RmanTag } from '../values/RmanTag';
import { classifyCatalogable, type CatalogableKind } from '../core/pieceValidation';
import { NO_ARCHIVED_LOG } from '../core/datafileCopyListing';
import { ORACLE_CONFIG, ORACLE_ERRORS, missingFileOsLines, oracleError } from '@/database/oracle/OracleConfig';
import { RMAN_CATALOG_CONFIRMATION_PROMPT, RMAN_ERRORS, rmanFailure, rmanMessage, rmanStack, rmanStackAfter } from '../core/RmanMessages';

const UNCATALOGED = new WeakMap<IRmanCatalogRepository, Map<string, BackupSet>>();

export function rememberUncataloged(catalog: IRmanCatalogRepository, set: BackupSet): void {
  const known = UNCATALOGED.get(catalog) ?? new Map<string, BackupSet>();
  for (const piece of set.pieces) known.set(piece.path, set);
  UNCATALOGED.set(catalog, known);
}

function recatalogued({ catalog, ctx }: Repository, path: string, tag?: string): Result<BackupSet, RmanError> | null {
  const old = UNCATALOGED.get(catalog)?.get(path);
  if (old === undefined) return null;
  const first = old.pieces[0];
  const created = BackupSetFactory.createBackupSet({
    type: old.type, level: old.level, tag: tag === undefined ? old.tag : RmanTag.of(tag), scn: first.checkpointScn.value, path: first.path, sizeBytes: first.sizeBytes,
    nowMs: old.completionTime, elapsedMs: old.completionTime - old.startTime, datafiles: old.datafiles, archivedLogs: old.archivedLogs,
    compressed: first.compressed, encrypted: first.encrypted, autobackup: old.autobackup, spfileIncluded: old.spfileIncluded,
  });
  const recorded = catalog.recordBackupSet(created);
  if (!recorded.ok) return recorded as Result<BackupSet, RmanError>;
  UNCATALOGED.get(catalog)?.delete(path);
  ctx.mountedControlFile?.()?.recallBackup(path, created.bsKey, created.pieces[0].key.bpKey);
  return ok(created);
}

export type CatalogKind = 'DATAFILECOPY' | 'CONTROLFILECOPY' | 'BACKUPPIECE' | 'ARCHIVELOG' | 'START_WITH' | 'RECOVERY_AREA';

const ETIQUETTE: Record<string, string> = {
  DATAFILECOPY: 'datafile copy',
  BACKUPPIECE:  'backup piece',
  ARCHIVELOG:   'archived log',
  CONTROLFILECOPY: 'control file copy',
};

export class CatalogCommand implements IRmanCommand<string[]> {
  readonly name = 'CATALOG';

  constructor(private readonly _kind: CatalogKind) {}

  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    if (this._kind === 'START_WITH' || this._kind === 'RECOVERY_AREA') {
      return this._balayer(args, cmdCtx);
    }
    const raw = (args[0] ?? '').trim();
    const m = raw.match(/^'([^']+)'((?:\s+(?:TAG\s+'?[^'\s]+'?|LEVEL\s+\d))*)$/i);
    if (!m) {
      return err(rmanFailure(RMAN_ERRORS.RMAN_01009_CATALOG_PATH, this._kind));
    }
    const path = m[1];
    if (!cmdCtx.ctx.vfs.fileExists(path)) {
      return err(this._missingFile(path, cmdCtx));
    }
    const wantedTag = /\bTAG\s+'?([^'\s]+)'?/i.exec(m[2])?.[1];
    if (this._kind === 'DATAFILECOPY') {
      const snapshot = cmdCtx.catalog.listAll();
      const present = snapshot.ok ? snapshot.value.sets.find(set => set.type === 'DATAFILECOPY' && set.pieces.some(piece => piece.path === path)) : undefined;
      if (present !== undefined && cmdCtx.catalog.deleteBackupSet(present.bsKey).ok) rememberUncataloged(cmdCtx.catalog, present);
    }
    const returning = this._kind === 'CONTROLFILECOPY' || this._kind === 'BACKUPPIECE' || this._kind === 'DATAFILECOPY' ? recatalogued(cmdCtx, path, wantedTag) : null;
    if (returning !== null) {
      if (returning.ok === false) return returning;
      const piece = returning.value.pieces[0];
      const identity = `RECID=${recidOf(piece)} STAMP=${oracleStamp(cmdCtx.ctx, piece.completionTime)}`;
      return ok(this._kind === 'CONTROLFILECOPY'
        ? ['cataloged control file copy', `control file copy file name=${path} ${identity}`]
        : this._kind === 'DATAFILECOPY'
          ? ['cataloged datafile copy', `datafile copy file name=${path} ${identity}`]
          : ['channel default: cataloged backup piece', `backup piece handle=${path} ${identity}`]);
    }
    if (this._kind === 'CONTROLFILECOPY') {
      return err(rmanFailure(RMAN_ERRORS.RMAN_01009_UNKNOWN_COMMAND, `catalog controlfilecopy ${raw}`));
    }
    // Ce que le fichier EST decide : un journal archive catalogue comme
    // piece de sauvegarde est un enregistrement qui ment au catalogue.
    const nature = classifyCatalogable(cmdCtx.ctx.vfs, path);
    if (nature !== null && nature !== this._kind) {
      return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_07517, path, ETIQUETTE[this._kind])));
    }
    const ligne = this._enregistrer(path, this._kind as 'DATAFILECOPY' | 'BACKUPPIECE' | 'ARCHIVELOG', cmdCtx, wantedTag);
    if (ligne.ok === false) return ligne;
    return ok([ligne.value]);
  }

  private _missingFile(path: string, cmdCtx: RmanCommandContext): RmanError {
    const osError = missingFileOsLines(7);
    const at = formatFailureTime(rmanWall(cmdCtx.ctx));
    if (this._kind === 'DATAFILECOPY' || this._kind === 'CONTROLFILECOPY' || this._kind === 'ARCHIVELOG') {
      return rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03009_CATALOG, at), oracleError(ORACLE_ERRORS.ORA_19625, path), ORACLE_ERRORS.ORA_27037, ...osError);
    }
    if (this._kind === 'BACKUPPIECE') {
      return rmanStackAfter(
        [oracleError(ORACLE_ERRORS.ORA_19870, path), oracleError(ORACLE_ERRORS.ORA_19505, path), ORACLE_ERRORS.ORA_27037, ...osError],
        rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'catalog', at),
        RMAN_ERRORS.RMAN_06209, RMAN_ERRORS.RMAN_06211, RMAN_ERRORS.RMAN_06212, RMAN_ERRORS.RMAN_06213, rmanMessage(RMAN_ERRORS.RMAN_06214_PIECE, path));
    }
    return rmanFailure(RMAN_ERRORS.RMAN_06004_PIECE, path);
  }

  private _enregistrer(
    path: string, nature: 'DATAFILECOPY' | 'BACKUPPIECE' | 'ARCHIVELOG', cmdCtx: Repository, tag?: string,
  ): Result<string, RmanError> {
    const returning = nature === 'ARCHIVELOG' ? null : recatalogued(cmdCtx, path, tag);
    if (returning !== null) return returning.ok ? ok(path) : returning as Result<string, RmanError>;
    if (nature === 'ARCHIVELOG') {
      if ((cmdCtx.ctx.getArchivedLogs?.() ?? []).some(log => log.path === path)) cmdCtx.ctx.recordArchivedLogDeleted?.(path);
      cmdCtx.ctx.catalogArchivedLog?.(path);
      const cataloged = (cmdCtx.ctx.getArchivedLogs?.() ?? []).find(log => log.path === path);
      const identity = cataloged?.recid === undefined ? '' : ` RECID=${cataloged.recid} STAMP=${archivedLogStamp(cmdCtx.ctx, cataloged)}`;
      return ok(`cataloged archived log\narchived log file name=${path}${identity}`);
    }
    const ckp = Scn.of(1_892_354);
    const set = BackupSetFactory.createBackupSet({
      type:      nature === 'DATAFILECOPY' ? 'DATAFILECOPY' : 'FULL',
      level:     0,
      tag:       tag === undefined ? undefined : RmanTag.of(tag),
      path,
      sizeBytes: 0,
      nowMs:     rmanNowMs(cmdCtx.ctx),
      datafiles: nature === 'DATAFILECOPY' ? [Object.freeze({
        fileNo:  0,
        level:   0 as 0 | 1,
        ckpScn:  ckp.ok ? ckp.value : Scn.ZERO,
        ckpTime: rmanNowMs(cmdCtx.ctx),
        path,
      })] : [],
    });
    const r = cmdCtx.catalog.recordBackupSet(set);
    if (!r.ok) return r as Result<string, RmanError>;
    if (nature === 'DATAFILECOPY') return ok(`cataloged datafile copy\ndatafile copy file name=${path} RECID=${recidOf(set.pieces[0])} STAMP=${oracleStamp(cmdCtx.ctx, set.completionTime)}`);
    if (nature === 'BACKUPPIECE') return ok(`channel default: cataloged backup piece\nbackup piece handle=${path} RECID=${recidOf(set.pieces[0])} STAMP=${oracleStamp(cmdCtx.ctx, set.completionTime)}`);
    return ok(`cataloged ${ETIQUETTE[nature]}: ${path}`);
  }

  preview(args: string[], cmdCtx: RmanCommandContext): Result<DeletionPreview | null, RmanError> {
    if (this._kind !== 'START_WITH' && this._kind !== 'RECOVERY_AREA') return ok(null);
    const scan = this._scan(args, cmdCtx);
    if (scan.ok === false) return scan;
    if (scan.value.unknown.length === 0) return ok(null);
    const { header, unknown } = scan.value;
    const listing = [...header, 'List of Files Unknown to the Database', '=====================================', ...unknown.map(f => `File Name: ${f.path}`), ''];
    return ok({
      listing,
      prompt: RMAN_CATALOG_CONFIRMATION_PROMPT,
      proceed: () => this._catalogUnknown(unknown, cmdCtx),
    });
  }

  catalogEverything(cmdCtx: Repository): string[] {
    const scan = this._scan([], cmdCtx);
    if (scan.ok === false) return [];
    return scan.value.unknown.filter(file => this._enregistrer(file.path, file.nature, cmdCtx).ok).map(file => file.path);
  }

  private _scan(args: string[], cmdCtx: Repository): Result<{ header: string[]; unknown: Array<{ path: string; nature: Exclude<CatalogableKind, null> }> }, RmanError> {
    let prefix: string;
    let header: string[];
    if (this._kind === 'RECOVERY_AREA') {
      const area = cmdCtx.ctx.getSpfileParam('db_recovery_file_dest');
      header = ['searching for all files in the recovery area', ''];
      if (!area) {
        const at = formatFailureTime(rmanWall(cmdCtx.ctx));
        return err({ ...rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'catalog', at), ORACLE_ERRORS.ORA_19801, 'Help: https://docs.oracle.com/error-help/db/ora-19801/'), preamble: header });
      }
      prefix = area;
    } else {
      prefix = (args[0] ?? '').trim().match(/^'([^']+)'/)?.[1] ?? '';
      if (!prefix) return err(rmanFailure(RMAN_ERRORS.RMAN_01009_CATALOG_START_WITH));
      header = [`searching for all files that match the pattern ${prefix}`, ''];
    }
    const found = cmdCtx.ctx.vfs.listFilesRecursively?.(prefix) ?? [];
    const snap = cmdCtx.catalog.listAll();
    if (snap.ok === false) return snap;
    const known = new Set<string>();
    for (const s of snap.value.sets) for (const p of s.pieces) known.add(p.path);
    for (const l of cmdCtx.ctx.getArchivedLogs?.() ?? []) known.add(l.path);
    const unknown: Array<{ path: string; nature: Exclude<CatalogableKind, null> }> = [];
    for (const path of found) {
      if (known.has(path)) continue;
      const nature = classifyCatalogable(cmdCtx.ctx.vfs, path);
      if (nature === null) continue;
      unknown.push({ path, nature });
    }
    return ok({ header, unknown });
  }

  private _catalogUnknown(unknown: Array<{ path: string; nature: Exclude<CatalogableKind, null> }>, cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    const lines = ['cataloging files...', 'cataloging done', '', 'List of Cataloged Files', '======================='];
    for (const f of unknown) {
      const written = this._enregistrer(f.path, f.nature, cmdCtx);
      if (written.ok === false) return written;
      lines.push(`File Name: ${f.path}`);
    }
    lines.push('');
    return ok(lines);
  }

  private _balayer(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    const scan = this._scan(args, cmdCtx);
    if (scan.ok === false) return scan;
    const { header, unknown } = scan.value;
    if (unknown.length === 0) return ok([...header, 'no files found to be unknown to the database', '']);
    const listing = [...header, 'List of Files Unknown to the Database', '=====================================', ...unknown.map(f => `File Name: ${f.path}`), ''];
    const cataloged = this._catalogUnknown(unknown, cmdCtx);
    return cataloged.ok === false ? cataloged : ok([...listing, ...cataloged.value]);
  }
}

export function catalogRecoveryAreaFiles(repository: Repository): string[] {
  return new CatalogCommand('RECOVERY_AREA').catalogEverything(repository);
}

export type UncatalogByNameKind = 'BACKUPPIECE' | 'ARCHIVELOG' | 'ARCHIVELOG_ALL' | 'CONTROLFILECOPY' | 'DATAFILECOPY';

export class UncatalogByNameCommand implements IRmanCommand<string[]> {
  readonly name = 'CHANGE';

  constructor(private readonly _kind: UncatalogByNameKind) {}

  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    const path = (args[0] ?? '').trim().match(/^'([^']+)'$/)?.[1] ?? '';
    const snap = cmdCtx.catalog.listAll();
    if (snap.ok === false) return snap;
    if (this._kind === 'ARCHIVELOG_ALL') return ok(this._uncatalogLogs(cmdCtx, undefined));
    const isLog = this._kind === 'ARCHIVELOG';
    const known = isLog
      ? (cmdCtx.ctx.getArchivedLogs?.() ?? []).some(log => log.path === path)
      : snap.value.sets.some(set => set.pieces.some(piece => piece.path === path));
    if (isLog && known) return ok(this._uncatalogLogs(cmdCtx, path));
    const owner = isLog ? undefined : snap.value.sets.find(set => set.pieces.some(piece => piece.path === path));
    if (known && owner !== undefined) {
      const piece = owner.pieces.find(candidate => candidate.path === path)!;
      const removed = cmdCtx.catalog.deleteBackupSet(owner.bsKey);
      if (!removed.ok) return removed as Result<string[], RmanError>;
      rememberUncataloged(cmdCtx.catalog, owner);
      const kind = this._kind === 'CONTROLFILECOPY' ? 'control file copy' : this._kind === 'DATAFILECOPY' ? 'datafile copy' : 'backup piece';
      const handle = this._kind === 'BACKUPPIECE' ? 'handle' : 'file name';
      return ok([`uncataloged ${kind}`, `${kind} ${handle}=${path} RECID=${recidOf(piece)} STAMP=${oracleStamp(cmdCtx.ctx, piece.completionTime)}`, 'Uncataloged 1 objects', '', '']);
    }
    if (known) return err(rmanFailure(RMAN_ERRORS.RMAN_01009_UNKNOWN_COMMAND, `change ${this._kind.toLowerCase()} '${path}' uncatalog`));
    const at = formatFailureTime(rmanWall(cmdCtx.ctx));
    const failure = rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'uncatalog', at);
    if (this._kind === 'ARCHIVELOG') return err(rmanStack(failure, RMAN_ERRORS.RMAN_20240, rmanMessage(RMAN_ERRORS.RMAN_06046, path)));
    if (this._kind === 'CONTROLFILECOPY') return err(rmanStack(failure, RMAN_ERRORS.RMAN_20220, rmanMessage(RMAN_ERRORS.RMAN_06090, path)));
    if (this._kind === 'DATAFILECOPY') return err(rmanStack(failure, RMAN_ERRORS.RMAN_20230, rmanMessage(RMAN_ERRORS.RMAN_06015, path)));
    return err(rmanStack(failure, RMAN_ERRORS.RMAN_20260, RMAN_ERRORS.RMAN_06092));
  }

  private _uncatalogLogs(cmdCtx: RmanCommandContext, only: string | undefined): string[] {
    const { ctx } = cmdCtx;
    const logs = (ctx.getArchivedLogs?.() ?? []).filter(log => only === undefined || log.path === only);
    if (logs.length === 0) return [NO_ARCHIVED_LOG, ''];
    const lines = logs.flatMap((log, index) => {
      ctx.recordArchivedLogDeleted?.(log.path);
      return ['uncataloged archived log', `archived log file name=${log.path} RECID=${log.recid ?? index + 1} STAMP=${archivedLogStamp(ctx, log)}`];
    });
    return [...lines, `Uncataloged ${logs.length} objects`, '', ''];
  }
}
