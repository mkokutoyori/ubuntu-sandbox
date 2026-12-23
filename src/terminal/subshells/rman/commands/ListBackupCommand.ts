/**
 * ListBackupCommand — synchronous read from the catalog.
 *
 * Returns either the SUMMARY view (one row per set) or the detailed
 * view (set + pieces + datafiles).
 */


import { dbUniqueNameOf } from '../core/databaseRole';
import { catalogTime } from '../catalog/recovery/CatalogStore';
import { incarnationOfCatalogLines } from './RecoveryCatalogCommands';
import { err, ok, type Result } from '../core/Result';
import { completedWithin, parseCompletedClause } from '../core/completedTime';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import type { BackupSet } from '../catalog/types';
import type { IRmanOracleContext } from '../integration/IRmanOracleContext';
import { formatFailureTime, formatOracleDate, rmanNowMs, rmanWall } from '../core/pureUtils';
import { archivedLogLines, backupSetLines, backupSummaryLines, lvCode, setStatusCode, type IncludedFileFocus } from '../core/backupSetReport';
import { likeRegExp } from '@/database/oracle/functions/likePattern';
import { archivedLogTimeFailure, inCurrentIncarnation, parseArchivedLogRange, selectArchivedLogs, selectBackedUpArchivedLogs, timesBackedUp, type ArchivedLogRange } from '../core/archivedLogRange';
import { renderTable, type TableColumn, type TableStyle } from '@/network/devices/shells/cli/TextTable';
import { RMAN_ERRORS, rmanFailure, rmanMessage, rmanStack } from '../core/RmanMessages';
import { unknownTargetFailure } from '../core/unknownTarget';
import { ORACLE_CONFIG, ORACLE_ERRORS } from '@/database/oracle/OracleConfig';
import { controlfileCopyLines, datafileCopyLines, NO_ARCHIVED_LOG, NO_BACKUP, NO_CONTROLFILE_COPY, NO_FOREIGN_ARCHIVED_LOG, NO_DATAFILE_COPY, selectControlfileCopies, selectDatafileCopies } from '../core/datafileCopyListing';

const RMAN_TABLE: TableStyle = { gap: 1, rule: true };

export const LIST_BACKUP_SCOPE = 'DATABASE|DATAFILE\\s+\\d+(?:\\s*,\\s*\\d+)*|TABLESPACE\\s+\\w[\\w$#]*(?:\\s*,\\s*\\w[\\w$#]*)*|ARCHIVELOG ALL|CONTROLFILE|SPFILE';

export type ListVariant = 'LIKE_REFUSED' | 'COPY_FILTERED' | 'ARCHIVELOG_COPY_TAGGED' | 'SUMMARY' | 'DETAIL' | 'OF' | 'BY_FILE' | 'ARCHIVELOG' | 'EXPIRED' | 'EXPIRED_COPY' | 'EXPIRED_COPY_RECOVERABLE' | 'COPY' | 'COPY_RECOVERABLE' | 'INCARNATION' | 'TAG' | 'BACKUPSET' | 'RESTORE_POINT' | 'PLUGGABLE' | 'FOREIGN_ARCHIVELOG' | 'EXPIRED_DATAFILECOPY' | 'DATAFILECOPY_KEY' | 'RAFTLOG' | 'DATAFILECOPY_TAG' | 'DATAFILECOPY_NAME' | 'DATAFILECOPY_LIKE';

export function backsUp(set: BackupSet, specification: string, tablespaceFiles: ReadonlySet<number>): boolean {
  if (/^TABLESPACE\s+\S+/i.test(specification)) return set.datafiles.some(entry => tablespaceFiles.has(entry.fileNo));
  const datafiles = /^DATAFILE\s+(\d+(?:\s*,\s*\d+)*)$/i.exec(specification);
  if (datafiles !== null) {
    const wanted = datafiles[1].split(',').map(part => Number(part.trim()));
    return set.datafiles.some(entry => wanted.includes(entry.fileNo));
  }
  switch (specification.toUpperCase()) {
    case 'DATABASE':        return set.type === 'FULL' || set.type === 'INCREMENTAL_0' || set.type === 'INCREMENTAL_1';
    case 'ARCHIVELOG ALL':  return set.type === 'ARCHIVELOG';
    case 'CONTROLFILE':     return set.type === 'CONTROLFILE';
    case 'SPFILE':          return set.type === 'SPFILE' || (set.type === 'CONTROLFILE' && set.spfileIncluded === true);
    default:                return false;
  }
}

function includedFileFocus(specification: string): IncludedFileFocus | undefined {
  switch (specification.toUpperCase()) {
    case 'CONTROLFILE': return 'controlfile';
    case 'SPFILE':      return 'spfile';
    default:            return undefined;
  }
}

export function tablespaceNamesOf(specification: string): string[] {
  const names = /^TABLESPACE\s+(.+)$/i.exec(specification)?.[1];
  return names === undefined ? [] : names.split(',').map(name => name.trim().toUpperCase());
}

const INCARNATION_RULE = '------- ------- -------- ---------------- --- ---------- ----------';

const unreadableTime = (ctx: IRmanOracleContext): RmanError => rmanStack(
  rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'list', formatFailureTime(rmanWall(ctx))),
  ORACLE_ERRORS.ORA_01858,
  'Help: https://docs.oracle.com/error-help/db/ora-01858/');

export class ListBackupCommand implements IRmanCommand<string[]> {
  readonly name = 'LIST BACKUP';
  constructor(private readonly variant: ListVariant = 'DETAIL') {}

  execute(args: string[], { catalog, policy, ctx, recoveryCatalog }: RmanCommandContext): Result<string[], RmanError> {
    if (this.variant === 'LIKE_REFUSED') {
      return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'list', formatFailureTime(rmanWall(ctx))), RMAN_ERRORS.RMAN_06143));
    }
    if (this.variant === 'ARCHIVELOG_COPY_TAGGED') return ok(['']);
    if (this.variant === 'COPY_FILTERED') {
      const snapshot = catalog.listAll();
      if (snapshot.ok === false) return snapshot;
      const scope = args.find(arg => /^OF\s/i.test(arg ?? ''))?.replace(/^OF\s+/i, '').toUpperCase() ?? '';
      const filters = args.filter(arg => !/^OF\s/i.test(arg ?? '')).join(' ');
      const tag = /\bTAG\s+(?:'([^']*)'|"([^"]*)"|([A-Za-z_][\w$#]*))/i.exec(filters)?.slice(1).find(value => value !== undefined)?.toUpperCase();
      const like = /\bLIKE\s+'([^']*)'/i.exec(filters)?.[1];
      const recoverable = /\bRECOVERABLE\b/i.test(filters);
      const completed = /\bCOMPLETED\s+.+$/i.exec(filters)?.[0];
      const window = completed === undefined ? null : parseCompletedClause(completed, rmanNowMs(ctx), ctx.hostZoneName?.());
      if (completed !== undefined && window === null) return err(unreadableTime(ctx));
      const matches = like === undefined ? null : likeRegExp(like);
      const kept = (set: BackupSet): boolean => (matches === null || set.pieces.some(piece => matches.test(piece.path))) && (window === null || completedWithin(window, set.completionTime));
      const expired = new Set(snapshot.value.pieces.filter(piece => piece.status === 'EXPIRED').map(piece => piece.bsKey));
      const fileNo = /^DATAFILE\s+(\d+)$/.exec(scope)?.[1];
      const tablespace = /^TABLESPACE\s+(\S+)$/.exec(scope)?.[1];
      const datafileCopies = selectDatafileCopies(snapshot.value.sets, ctx, { tag, fileNo, tablespace }).filter(kept);
      const controlCopies = selectControlfileCopies(snapshot.value.sets, { tag }).filter(kept);
      const datafileLines = datafileCopies.length === 0 ? [NO_DATAFILE_COPY] : datafileCopyLines(datafileCopies, ctx, expired);
      const controlLines = controlCopies.length === 0 ? [NO_CONTROLFILE_COPY] : ['', ...controlfileCopyLines(controlCopies, ctx, expired)];
      const controlSection = scope === '' || scope === 'CONTROLFILE' ? (recoverable && controlCopies.length === 0 ? [NO_CONTROLFILE_COPY] : controlLines) : [];
      const datafileSection = scope === 'CONTROLFILE' || (recoverable && datafileCopies.length === 0) ? [] : datafileLines;
      return ok(recoverable ? [...controlSection, ...datafileSection, ''] : [...datafileSection, ...controlSection, '']);
    }
    if (this.variant === 'RESTORE_POINT') {
      const spec = args[0] ?? 'ALL';
      const wanted = /^ALL$/i.test(spec) ? undefined : /^['"]/.test(spec) ? spec.slice(1, -1) : spec.toUpperCase();
      const shown = (ctx.getRestorePoints?.() ?? []).filter(point => wanted === undefined || point.name === wanted).sort((a, b) => a.scn - b.scn);
      const columns: ReadonlyArray<TableColumn<typeof shown[number]>> = [
        { header: 'SCN',      width: 16, value: point => String(point.scn) },
        { header: 'RSP Time', width: 9,  value: () => '' },
        { header: 'Type',     width: 10, value: point => point.guarantee ? 'GUARANTEED' : point.preserved ? 'PRESERVED' : '' },
        { header: 'Time',     width: 9,  value: point => formatOracleDate(rmanWall(ctx, point.time.getTime())) },
        { header: 'Name', width: 4,      value: point => point.name },
      ];
      return ok([...renderTable(shown, columns, { gap: 1, rule: true }), '']);
    }
    if (this.variant === 'EXPIRED_DATAFILECOPY') return ok([NO_DATAFILE_COPY, '']);
    if (this.variant === 'FOREIGN_ARCHIVELOG') return ok([NO_FOREIGN_ARCHIVED_LOG, '']);
    if (this.variant === 'EXPIRED_COPY') return ok([NO_DATAFILE_COPY, NO_CONTROLFILE_COPY, NO_ARCHIVED_LOG, '']);
    if (this.variant === 'PLUGGABLE') {
      return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'list', formatFailureTime(rmanWall(ctx))), rmanMessage(RMAN_ERRORS.RMAN_06813, (args[0] ?? '').toUpperCase())));
    }
    if (this.variant === 'INCARNATION') {
      const named = args.find(arg => arg !== undefined && arg !== '');
      if (named !== undefined && named.toUpperCase() !== ctx.dbName.toUpperCase()) return ok(['']);
      if (recoveryCatalog) {
        if (!recoveryCatalog.installed()) return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'list', formatFailureTime(rmanWall(ctx))), RMAN_ERRORS.RMAN_06428));
        const [title, ...cataloged] = incarnationOfCatalogLines(recoveryCatalog.incarnations(), time => formatOracleDate(rmanWall(ctx, catalogTime(time, ctx.hostZoneName?.()))));
        return ok(['', 'List of Database Incarnations', title, INCARNATION_RULE, ...cataloged, '']);
      }
      const known = ctx.getIncarnations?.() ?? [];
      const rows = (known.length > 0 ? known : [{ key: 1, status: 'CURRENT' as const, resetScn: 1, resetTime: new Date(rmanNowMs(ctx)) }]).map(inc => ({
        incKey: inc.key, status: inc.status, resetScn: inc.resetScn,
        resetTime: formatOracleDate(rmanWall(ctx, inc.resetTime.getTime())),
      }));
      const columns: ReadonlyArray<TableColumn<typeof rows[number]>> = [
        { header: 'DB Key',     width: 7,  value: row => String(row.incKey) },
        { header: 'Inc Key',    width: 7,  value: row => String(row.incKey) },
        { header: 'DB Name',    width: 8,  value: () => ctx.dbName },
        { header: 'DB ID',      width: 16, value: () => String(ctx.dbId.value) },
        { header: 'STATUS',     width: 7,  value: row => row.status },
        { header: 'Reset SCN',  width: 10, value: row => String(row.resetScn) },
        { header: 'Reset Time',            value: row => row.resetTime },
      ];
      const [header, ...body] = renderTable(rows, columns, { gap: 1, rule: false });
      return ok(['', 'List of Database Incarnations', header, INCARNATION_RULE, ...body, '']);
    }
    const snap = catalog.listAll();
    if (snap.ok === false) return snap;

    if (this.variant === 'ARCHIVELOG' && ctx.getArchivedLogs) {
      const range = parseArchivedLogRange(args[0] ?? 'ALL', rmanNowMs(ctx), ctx.hostZoneName?.());
      if (/\bTAG\s+\S/i.test(args[0] ?? '')) return ok(['']);
      if (range.timeError !== undefined) return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'list', formatFailureTime(rmanWall(ctx))), ...archivedLogTimeFailure(range.timeError)));
      if (/\bCOMPLETED\b/i.test(args[0] ?? '') && range.completed === undefined) return err(unreadableTime(ctx));
      return ok(this._archivedLogCopies(range, snap.value.sets, ctx, false, /^ALL\b/i.test(args[0] ?? 'ALL')));
    }
    if (this.variant === 'ARCHIVELOG') {
      const arc = snap.value.sets.filter(s => s.type === 'ARCHIVELOG');
      if (arc.length === 0) return ok([NO_ARCHIVED_LOG, '']);
      return ok(this._detail(arc, ctx));
    }
    if (this.variant === 'EXPIRED' && /^ARCHIVELOG\b/i.test(args[0] ?? '') && ctx.getArchivedLogs) {
      return ok(this._archivedLogCopies(parseArchivedLogRange(args[0]), snap.value.sets, ctx, true));
    }
    if (this.variant === 'EXPIRED') {
      const expiredKeys = new Set(snap.value.pieces.filter(piece => piece.status === 'EXPIRED').map(piece => piece.bsKey));
      const expiredSets = snap.value.sets.filter(set => expiredKeys.has(set.bsKey));
      if (expiredSets.length === 0) return ok([NO_BACKUP, '']);
      return ok((args[0] ?? '').toUpperCase() === 'SUMMARY' ? backupSummaryLines(expiredSets, ctx) : this._detail(expiredSets, ctx));
    }
    if (this.variant === 'RAFTLOG') return ok([]);
    if (this.variant === 'DATAFILECOPY_TAG') {
      const tag = (args[0] ?? '').replace(/^'|'$/g, '').toUpperCase();
      const tagged = selectDatafileCopies(snap.value.sets, ctx, {}).filter(set => set.tag.label.toUpperCase() === tag);
      if (tagged.length > 0) return ok([...datafileCopyLines(tagged, ctx), '']);
      return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'list', formatFailureTime(rmanWall(ctx))), RMAN_ERRORS.RMAN_20232));
    }
    if (this.variant === 'DATAFILECOPY_NAME' || this.variant === 'DATAFILECOPY_LIKE') {
      const text = (args[0] ?? '').replace(/^'|'$/g, '');
      const all = selectDatafileCopies(snap.value.sets, ctx, {});
      const absolute = text.startsWith('/') ? text : `${ORACLE_CONFIG.HOME}/dbs/${text}`;
      const matches = this.variant === 'DATAFILECOPY_NAME' ? (set: BackupSet): boolean => set.pieces.some(piece => piece.path === absolute) : ((): ((set: BackupSet) => boolean) => { const pattern = likeRegExp(text); return set => set.pieces.some(piece => pattern.test(piece.path)); })();
      const found = all.filter(matches);
      if (found.length > 0) return ok([...datafileCopyLines(found, ctx), '']);
      if (this.variant === 'DATAFILECOPY_LIKE') return ok([NO_DATAFILE_COPY, '']);
      return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'list', formatFailureTime(rmanWall(ctx))), RMAN_ERRORS.RMAN_20230, rmanMessage(RMAN_ERRORS.RMAN_06015, absolute)));
    }
    if (this.variant === 'DATAFILECOPY_KEY') {
      const key = Number(args[0]);
      const found = selectDatafileCopies(snap.value.sets, ctx, {}).filter(set => set.bsKey === key);
      if (found.length === 0) return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'list', formatFailureTime(rmanWall(ctx))), RMAN_ERRORS.RMAN_20230));
      return ok([...datafileCopyLines(found, ctx), '']);
    }
    if (this.variant === 'EXPIRED_COPY_RECOVERABLE') {
      if (args[0] !== undefined) return this._copies(snap.value.sets, args[0], ctx, new Set<number>(), true);
      const copies = selectDatafileCopies(snap.value.sets, ctx, {});
      const controlCopies = selectControlfileCopies(snap.value.sets, {});
      return ok([
        ...(controlCopies.length === 0 ? [NO_CONTROLFILE_COPY] : [...controlfileCopyLines(controlCopies, ctx, new Set<number>())]),
        NO_ARCHIVED_LOG,
        ...datafileCopyLines(copies, ctx, new Set<number>()),
        '',
      ]);
    }
    if (this.variant === 'COPY' || this.variant === 'COPY_RECOVERABLE') return this._copies(snap.value.sets, args[0], ctx, new Set(snap.value.pieces.filter(piece => piece.status === 'EXPIRED').map(piece => piece.bsKey)), this.variant === 'COPY_RECOVERABLE');
    if (this.variant === 'TAG') {
      const tagged = snap.value.sets.filter(set => set.tag.label.toUpperCase() === (args[0] ?? '').toUpperCase());
      return ok(tagged.length === 0 ? [NO_BACKUP, ''] : this._detail(tagged, ctx));
    }
    if (this.variant === 'BACKUPSET') {
      const keys = (args[0] ?? '').split(',').map(part => Number(part.trim()));
      if (keys.some(key => !snap.value.sets.some(set => set.bsKey === key))) {
        return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'list', formatFailureTime(rmanWall(ctx))), RMAN_ERRORS.RMAN_20215, RMAN_ERRORS.RMAN_06159));
      }
      return ok(this._detail(keys.map(key => snap.value.sets.find(set => set.bsKey === key) as BackupSet), ctx));
    }

    let sets = snap.value.sets.filter(set => set.type !== 'DATAFILECOPY' && set.type !== 'CONTROLFILECOPY');
    if (this.variant === 'BY_FILE') return ok(this._byFile(sets, ctx));
    if (this.variant === 'OF' && /^ARCHIVELOG\b/i.test(args[0] ?? '')) {
      const range = parseArchivedLogRange(args[0]);
      const ranged = sets
        .filter(set => set.type === 'ARCHIVELOG')
        .map(set => ({ ...set, archivedLogs: selectBackedUpArchivedLogs(set.archivedLogs ?? [], range) }))
        .filter(set => (set.archivedLogs ?? []).length > 0);
      if (ranged.length === 0) return ok([NO_BACKUP, '']);
      return ok(this._detail(ranged, ctx));
    }
    if (this.variant === 'OF') {
      const specification = args[0] ?? '';
      const tablespaces = tablespaceNamesOf(specification);
      const fileNos = /^DATAFILE\s+(\d+(?:\s*,\s*\d+)*)$/i.exec(specification)?.[1]?.split(',').map(part => part.trim()) ?? [];
      const failedAt = [rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'list', formatFailureTime(rmanWall(ctx)))];
      for (const target of [...tablespaces.map(tablespace => ({ tablespace })), ...fileNos.map(fileNo => ({ fileNo }))]) {
        const unknownTarget = unknownTargetFailure(ctx.getDatafiles(), target, failedAt);
        if (unknownTarget !== null) return err(unknownTarget);
      }
      const tablespaceFiles = new Set(
        ctx.getDatafiles().filter(file => tablespaces.includes(file.tablespace.toUpperCase())).map(file => file.fileNo));
      sets = sets.filter(set => backsUp(set, specification, tablespaceFiles));
      if (sets.length === 0) return ok([NO_BACKUP, '']);
      return ok(this._detail(sets, ctx, includedFileFocus(specification)));
    }
    if (args[0] !== undefined) {
      const window = parseCompletedClause(args[0], rmanNowMs(ctx), ctx.hostZoneName?.());
      if (window === null) {
        return err(unreadableTime(ctx));
      }
      sets = sets.filter(set => completedWithin(window, set.completionTime));
      if (sets.length === 0) return ok([NO_BACKUP, '']);
    }
    if (sets.length === 0) {
      return ok([NO_BACKUP, '']);
    }
    return ok(this.variant === 'SUMMARY' ? backupSummaryLines(sets, ctx) : this._detail(sets, ctx));
  }


  private _archivedLogCopies(range: ArchivedLogRange, sets: ReadonlyArray<BackupSet>, ctx: IRmanOracleContext, onlyExpired = false, allListed = true): string[] {
    const known = (ctx.getArchivedLogs?.() ?? []).filter(log => !onlyExpired || log.expired === true);
    const selected = selectArchivedLogs(known, range, log => timesBackedUp(sets, log), inCurrentIncarnation(ctx));
    if (selected.length === 0 && (range.backedUpTimes !== undefined || (range.like !== undefined && allListed) || range.completed !== undefined)) return [''];
    return archivedLogLines(selected, dbUniqueNameOf(ctx), ctx);
  }

  private _copies(sets: ReadonlyArray<BackupSet>, specification: string | undefined, ctx: IRmanOracleContext, expired: ReadonlySet<number>, recoverable = false): Result<string[], RmanError> {
    const wanted = specification?.toUpperCase();
    const controlCopies = selectControlfileCopies(sets, {});
    const unmeasured = (): Result<string[], RmanError> => err(rmanFailure(RMAN_ERRORS.RMAN_01009_UNKNOWN_COMMAND, `list copy ${specification === undefined ? '' : `of ${specification.toLowerCase()} `}recoverable`));
    if (wanted === 'CONTROLFILE') return ok(controlCopies.length === 0 ? [NO_CONTROLFILE_COPY, ''] : [...controlfileCopyLines(controlCopies, ctx, expired), '']);
    if (wanted?.startsWith('ARCHIVELOG') && ctx.getArchivedLogs) return ok(this._archivedLogCopies(parseArchivedLogRange(specification ?? ''), sets, ctx));
    if (wanted === 'ARCHIVELOG ALL') return ok([NO_ARCHIVED_LOG, '']);
    const tablespace = /^TABLESPACE\s+(\S+)$/i.exec(specification ?? '')?.[1]?.toUpperCase();
    const fileNo = /^DATAFILE\s+(\d+)$/i.exec(specification ?? '')?.[1];
    const unknown = unknownTargetFailure(ctx.getDatafiles(), { fileNo, tablespace },
      [rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'list', formatFailureTime(rmanWall(ctx)))]);
    if (unknown !== null) return err(unknown);
    const copies = selectDatafileCopies(sets, ctx, { fileNo, tablespace });
    if (recoverable && specification !== undefined && copies.length === 0) return ok([]);
    const lines: string[] = [];
    const archivedCopies = specification === undefined && ctx.getArchivedLogs ? this._archivedLogCopies({}, sets, ctx) : [];
    const hasArchivedCopies = archivedCopies[0] === '';
    if (specification === undefined) lines.push(...(copies.length === 0 && !recoverable ? [NO_DATAFILE_COPY] : []), ...(controlCopies.length === 0 ? [NO_CONTROLFILE_COPY] : []), ...(hasArchivedCopies ? [] : [NO_ARCHIVED_LOG]));
    else if (copies.length === 0) return ok([NO_DATAFILE_COPY, '']);
    if (copies.length > 0) lines.push(...datafileCopyLines(copies, ctx, expired));
    if (specification === undefined && controlCopies.length > 0) lines.push('', ...controlfileCopyLines(controlCopies, ctx, expired));
    lines.push(...(hasArchivedCopies ? archivedCopies : ['']));
    return ok(lines);
  }

  private _byFile(sets: ReadonlyArray<BackupSet>, ctx: IRmanOracleContext): string[] {
    const shortDate = (epochMs: number): string => formatOracleDate(rmanWall(ctx, epochMs));
    const datafileRows = sets
      .filter(set => set.type !== 'ARCHIVELOG' && set.type !== 'CONTROLFILE' && set.type !== 'SPFILE' && set.type !== 'DATAFILECOPY' && set.type !== 'CONTROLFILECOPY')
      .flatMap(set => set.datafiles.map(entry => ({ set, entry })))
      .sort((a, b) => a.entry.fileNo - b.entry.fileNo || a.set.bsKey - b.set.bsKey);
    const newestFirst = (a: BackupSet, b: BackupSet): number => b.bsKey - a.bsKey;
    const controlfileSets = sets.filter(set => set.type === 'CONTROLFILE').sort(newestFirst);
    const spfileSets = sets.filter(set => set.type === 'SPFILE' || (set.type === 'CONTROLFILE' && set.spfileIncluded === true)).sort(newestFirst);
    const archivedLogRows = sets
      .filter(set => set.type === 'ARCHIVELOG')
      .flatMap(set => (set.archivedLogs ?? []).map(entry => ({ set, entry })))
      .sort((a, b) => a.entry.sequence - b.entry.sequence || a.set.bsKey - b.set.bsKey);
    if (datafileRows.length === 0 && controlfileSets.length === 0 && spfileSets.length === 0 && archivedLogRows.length === 0) {
      return [NO_BACKUP, ''];
    }
    const lines: string[] = [''];
    if (datafileRows.length > 0) {
      const columns: ReadonlyArray<TableColumn<typeof datafileRows[number]>> = [
        { header: 'File',  width: 4,  value: row => String(row.entry.fileNo) },
        { header: 'Key',   width: 7,  value: row => String(row.set.bsKey) },
        { header: 'TY',    width: 2,  ruleWidth: 1, value: () => 'B' },
        { header: 'LV',    width: 2,  value: row => lvCode(row.set) },
        { header: 'S',     width: 1,  value: row => setStatusCode(row.set) },
        { header: 'Ckp SCN',  width: 10, value: row => String(row.entry.ckpScn.value) },
        { header: 'Ckp Time', width: 9,  value: row => shortDate(row.entry.ckpTime) },
        { header: '#Pieces',  width: 7,  value: row => String(row.set.pieces.length) },
        { header: '#Copies',  width: 7,  value: () => '1' },
        { header: 'Compressed', width: 10, value: row => row.set.pieces.some(p => p.compressed) ? 'YES' : 'NO' },
        { header: 'Tag', ruleWidth: 3,            value: row => row.set.tag.label },
      ];
      lines.push('List of Datafile Backups', '========================', '', ...renderTable(datafileRows, columns, RMAN_TABLE), '');
    }
    if (archivedLogRows.length > 0) {
      const columns: ReadonlyArray<TableColumn<typeof archivedLogRows[number]>> = [
        { header: 'Thrd',     width: 4,  value: row => String(row.entry.thread) },
        { header: 'Seq',      width: 7,  value: row => String(row.entry.sequence) },
        { header: 'Low SCN',  width: 10, value: row => String(row.entry.lowScn) },
        { header: 'Low Time', width: 9,  value: row => shortDate(row.entry.lowTime) },
        { header: 'BS Key',   width: 7,  value: row => String(row.set.bsKey) },
        { header: 'S',        width: 1,  value: () => 'A' },
        { header: '#Pieces',  width: 7,  value: row => String(row.set.pieces.length) },
        { header: '#Copies',  width: 7,  value: () => '1' },
        { header: 'Compressed', width: 10, value: row => row.set.pieces.some(p => p.compressed) ? 'YES' : 'NO' },
        { header: 'Tag', ruleWidth: 3,       value: row => row.set.tag.label },
      ];
      lines.push('List of Archived Log Backups', '============================', '', ...renderTable(archivedLogRows, columns, RMAN_TABLE), '');
    }
    if (controlfileSets.length > 0) {
      const columns: ReadonlyArray<TableColumn<BackupSet>> = [
        { header: 'CF Ckp SCN', width: 10, value: set => String(set.pieces[0].checkpointScn.value) },
        { header: 'Ckp Time',   width: 9,  value: set => shortDate(set.completionTime) },
        { header: 'BS Key',     width: 7,  value: set => String(set.bsKey) },
        { header: 'S',          width: 1,  value: () => 'A' },
        { header: '#Pieces',    width: 7,  value: set => String(set.pieces.length) },
        { header: '#Copies',    width: 7,  value: () => '1' },
        { header: 'Compressed', width: 10, value: set => set.pieces.some(p => p.compressed) ? 'YES' : 'NO' },
        { header: 'Tag', ruleWidth: 3,              value: set => set.tag.label },
      ];
      lines.push('List of Control File Backups', '============================', '', ...renderTable(controlfileSets, columns, RMAN_TABLE));
      if (spfileSets.length === 0) lines.push('');
    }
    if (spfileSets.length > 0) {
      const columns: ReadonlyArray<TableColumn<BackupSet>> = [
        { header: 'Modification Time', width: 17, value: set => shortDate(set.completionTime) },
        { header: 'BS Key',            width: 7,  value: set => String(set.bsKey) },
        { header: 'S',                 width: 1,  value: () => 'A' },
        { header: '#Pieces',           width: 7,  value: set => String(set.pieces.length) },
        { header: '#Copies',           width: 7,  value: () => '1' },
        { header: 'Compressed',        width: 10, value: set => set.pieces.some(p => p.compressed) ? 'YES' : 'NO' },
        { header: 'Tag', ruleWidth: 3,             value: set => set.tag.label },
      ];
      lines.push('List of SPFILE Backups', '======================', '', ...renderTable(spfileSets, columns, RMAN_TABLE), '');
    }
    return lines;
  }

  private _detail(sets: ReadonlyArray<BackupSet>, ctx: IRmanOracleContext, focus?: IncludedFileFocus): string[] {
    return backupSetLines(sets, ctx, focus);
  }
}
