/**
 * ReportCommand — REPORT SCHEMA / NEED BACKUP / OBSOLETE / UNRECOVERABLE.
 *
 * Synchronous read from IRmanOracleContext (datafile list) and catalog.
 */

import { databaseRoleOf, dbUniqueNameOf } from '../core/databaseRole';
import { rmanNowMs } from '../core/pureUtils';
import { obsoleteTableLines } from '../core/obsoleteTable';
import { findObsolescence } from '../policy/archivedLogRetention';

import { ok, err, type Result } from '../core/Result';
import { RMAN_ERRORS, retentionPolicyLines, rmanFailure, rmanMessage, rmanStack } from '../core/RmanMessages';
import { formatFailureTime, rmanWall } from '../core/pureUtils';
import { excludedFromWholeBackup } from '../core/datafileCopyListing';
import { excludedFromWholeDatabase } from './BackupCommand';
import { unknownTargetFailure } from '../core/unknownTarget';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import type { IRetentionPolicy } from '../policy/IRetentionPolicy';
import { RedundancyPolicy } from '../policy/RedundancyPolicy';
import { RecoveryWindowPolicy } from '../policy/RecoveryWindowPolicy';
import type { IRmanOracleContext } from '../integration/IRmanOracleContext';
import type { SchemaMoment } from '../catalog/recovery/RecoveryCatalog';
import { parseRmanTime } from '../core/completedTime';
import { errorLines } from './RecoveryCatalogCommands';
import { ORACLE_ERRORS } from '@/database/oracle/OracleConfig';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import { newestFirst } from '../catalog/completionOrder';

/** Parse an optional REDUNDANCY n / RECOVERY WINDOW OF n DAYS suffix into a policy. */
function parsePolicySuffix(text: string, fallback: IRetentionPolicy): IRetentionPolicy {
  const r = text.match(/^REDUNDANCY\s+(\d+)$/i);
  if (r) return new RedundancyPolicy(parseInt(r[1], 10));
  const w = text.match(/^RECOVERY\s+WINDOW\s+OF\s+(\d+)\s+DAYS?$/i);
  if (w) return new RecoveryWindowPolicy(parseInt(w[1], 10));
  const d = text.match(/^DAYS\s+(\d+)$/i);
  if (d) return new RecoveryWindowPolicy(parseInt(d[1], 10));
  return fallback;
}

export class ReportCommand implements IRmanCommand<string[]> {
  readonly name = 'REPORT';
  constructor(private readonly mode: 'SCHEMA' | 'NEED_BACKUP' | 'OBSOLETE' | 'UNRECOVERABLE') {}

  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    const { ctx, catalog, policy } = cmdCtx;
    const suffix = (args[0] ?? '').trim();
    if (this.mode === 'OBSOLETE') {
      if (/^REDUNDANCY\s+0+$/i.test(suffix)) {
        return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'report', formatFailureTime(rmanWall(ctx))), RMAN_ERRORS.RMAN_06148));
      }
      if (/^(?:RECOVERY\s+WINDOW\s+OF\s+0+\s+DAYS?|DAYS\s+0+)$/i.test(suffix)) return ok(['no obsolete backups found', '']);
      if (/^ORPHAN$/i.test(suffix)) return ok(['no obsolete backups found', '']);
      const activePolicy = suffix ? parsePolicySuffix(suffix, policy) : policy;
      const snap = catalog.listAll();
      if (snap.ok === false) return snap;
      const deviceFilter = /^DEVICE\s+TYPE\s+(DISK|SBT(?:_TAPE)?)$/i.exec(suffix)?.[1].toUpperCase();
      const found = findObsolescence(activePolicy, snap.value.sets, ctx.getArchivedLogs?.() ?? [], rmanNowMs(ctx));
      const obsoleteLogs = found.logs;
      const obsolete = deviceFilter === undefined ? found.sets : found.sets.filter(set => set.pieces.some(piece => piece.deviceType === (deviceFilter === 'DISK' ? 'DISK' : 'SBT')));
      const lines = [
        ...(!/^(?:REDUNDANCY|RECOVERY\s+WINDOW|DAYS)\b/i.test(suffix) ? retentionPolicyLines(activePolicy.describe()) : []),
        ...(activePolicy.kind === 'recovery_window' && activePolicy.value > (Number(ctx.getSpfileParam('control_file_record_keep_time')) || 7) ? [rmanMessage(RMAN_ERRORS.RMAN_07553)] : []),
        ...(obsolete.length + obsoleteLogs.length === 0 ? ['no obsolete backups found'] : ['Report of obsolete backups and copies', ...obsoleteTableLines(obsolete, ctx, obsoleteLogs)]),
        '',
      ];
      return ok(lines);
    }
    if (this.mode === 'UNRECOVERABLE') {
      const scope = /^(TABLESPACE|DATAFILE)\s+(.+)$/i.exec(suffix);
      const kind = scope?.[1].toUpperCase();
      const names = (scope?.[2] ?? '').split(',').map(part => part.trim()).filter(Boolean);
      const known = ctx.getDatafiles();
      const unknown = scope === null ? null : unknownTargetFailure(known, kind === 'DATAFILE' ? { fileNo: scope[2] } : { tablespace: scope[2] },
        [rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'report', formatFailureTime(rmanWall(ctx)))]);
      if (unknown !== null) return err(unknown);
      const inScope = (fileNo: number): boolean => scope === null
        || (kind === 'DATAFILE' ? names.some(name => Number(name) === fileNo)
          : known.some(file => file.fileNo === fileNo && names.some(name => name.toUpperCase() === file.tablespace.toUpperCase())));
      const lines = [
        'Report of files that need backup due to unrecoverable operations',
        'File Type of Backup Required Name',
        '---- ----------------------- -----------------------------------',
      ];
      const touches = (ctx.getUnrecoverableFiles?.() ?? []).filter(file => inScope(file.fileNo));
      for (const df of touches) {
        lines.push(`${padToWidth(String(df.fileNo), 4)} full or incremental     ${df.path}`);
      }
      lines.push('');
      return ok(lines);
    }
    if (this.mode === 'SCHEMA') return this._schema(suffix, cmdCtx);
    const snap = catalog.listAll();
    if (snap.ok === false) return snap;
    const now = rmanNowMs(ctx);
    const DAY = 86_400_000;
    const covering = (fileNo: number) => snap.value.sets.filter(set => set.type !== 'ARCHIVELOG' && set.datafiles.some(entry => entry.fileNo === fileNo));
    const clause = suffix;
    const redundancy = /^REDUNDANCY\s+(\d+)$/i.exec(clause);
    const window = /^RECOVERY\s+WINDOW\s+OF\s+(\d+)\s+DAYS?$/i.exec(clause);
    const days = /^DAYS\s+(\d+)$/i.exec(clause);
    const incremental = /^INCREMENTAL\s+(\d+)$/i.exec(clause);
    const tablespaces = /^TABLESPACE\s+([\w$#]+(?:\s*,\s*[\w$#]+)*)$/i.exec(clause)?.[1]?.split(',').map(name => name.trim().toUpperCase());
    const fileNos = /^DATAFILE\s+(\d+(?:\s*,\s*\d+)*)$/i.exec(clause)?.[1]?.split(',').map(no => Number(no.trim()));
    const unscoped = clause === '' || /^DATABASE$/i.test(clause);
    const scoped = tablespaces !== undefined || fileNos !== undefined;
    if (!unscoped && !scoped && redundancy === null && window === null && days === null && incremental === null) {
      return err(rmanFailure(RMAN_ERRORS.RMAN_01009_UNKNOWN_COMMAND, `report need backup ${clause}`));
    }
    const policyGivenEarly = redundancy !== null || window !== null;
    const given = window ?? days;
    if (given !== null && Number(given[1]) < 1) {
      return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'report', formatFailureTime(rmanWall(ctx))), rmanMessage(RMAN_ERRORS.RMAN_06275, given[1])));
    }
    const unknownTarget = unknownTargetFailure(ctx.getDatafiles(), { fileNo: fileNos?.join(','), tablespace: tablespaces?.join(',') }, [rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'report', formatFailureTime(rmanWall(ctx)))]);
    if (unknownTarget !== null) {
      const policyLines = policyGivenEarly ? [] : retentionPolicyLines(policy.describe());
      return err({ ...unknownTarget, preamble: policyLines });
    }
    const files = ctx.getDatafiles().filter(df => (tablespaces === undefined || tablespaces.includes(df.tablespace.toUpperCase())) && (fileNos === undefined || fileNos.includes(df.fileNo)));
    const dashes = '---- ----- -----------------------------------------------------';
    const row = (fileNo: number, value: number, path: string, width = 5): string => `${padToWidth(String(fileNo), 4)} ${padToWidth(String(value), width)} ${path}`;
    if (incremental !== null) {
      const limit = Number(incremental[1]);
      const lines = ['Report of files that need more than ' + limit + ' incrementals during recovery', 'File Incrementals Name', '---- ------------ ----------------------------------------------'];
      for (const df of files) {
        const sets = covering(df.fileNo).sort(newestFirst);
        const base = sets.findIndex(set => set.type !== 'INCREMENTAL_1');
        const needed = base < 0 ? sets.length : base;
        if (needed > limit) lines.push(row(df.fileNo, needed, df.path, 12));
      }
      lines.push('');
      return ok(lines);
    }
    if (days !== null) {
      const limit = Number(days[1]);
      const lines = [`Report of files whose recovery needs more than ${limit} days of archived logs`, 'File Days  Name', dashes];
      for (const df of files) {
        const newest = Math.max(0, ...covering(df.fileNo).map(set => set.completionTime));
        const needed = newest === 0 ? limit + 1 : Math.floor((now - newest) / DAY);
        if (needed > limit) lines.push(row(df.fileNo, needed, df.path));
      }
      lines.push('');
      return ok(lines);
    }
    const policyGiven = redundancy !== null || window !== null;
    const zeroRedundancy = redundancy !== null && Number(redundancy[1]) === 0;
    const chosen: IRetentionPolicy = policyGiven && !zeroRedundancy ? parsePolicySuffix(clause, policy) : policy;
    const excluded = new Set(excludedFromWholeDatabase(cmdCtx));
    const byWindow = !zeroRedundancy && chosen.kind === 'recovery_window';
    const threshold = zeroRedundancy ? 0 : chosen.value ?? 1;
    const edge = now - threshold * DAY;
    const lines = [
      ...(policyGiven ? [] : retentionPolicyLines(chosen.describe())),
      byWindow ? `Report of files that must be backed up to satisfy ${threshold} days recovery window` : `Report of files with less than ${threshold} redundant backups`,
      byWindow ? 'File Days  Name' : 'File #bkps Name',
      dashes,
    ];
    for (const df of files) {
      const backups = covering(df.fileNo).filter(set => set.type !== 'INCREMENTAL_1');
      if (byWindow) {
        const oldest = backups.length === 0 ? undefined : Math.min(...backups.map(set => set.completionTime));
        if (oldest !== undefined && oldest <= edge) continue;
        lines.push(row(df.fileNo, oldest === undefined ? threshold : Math.floor((now - oldest) / DAY), df.path));
        continue;
      }
      if (backups.length >= threshold) continue;
      if (excluded.has(df.tablespace.toUpperCase())) {
        lines.push(excludedFromWholeBackup(df.fileNo));
        continue;
      }
      lines.push(row(df.fileNo, backups.length, df.path));
    }
    lines.push('');
    return ok(lines);
  }

  private _schema(moment: string, cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    const { ctx, recoveryCatalog, targetConnected } = cmdCtx;
    const failed = (...lines: readonly string[]): Result<string[], RmanError> =>
      err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'report', formatFailureTime(rmanWall(ctx))), ...lines));
    if (!recoveryCatalog) {
      if (moment !== '') return failed(RMAN_ERRORS.RMAN_06137);
      const files = ctx.getDatafiles().map(file => ({ ...file, rollback: file.tablespace.startsWith('UNDO') || file.tablespace === 'SYSTEM' }));
      const report = schemaLines(dbUniqueNameOf(ctx), files, ctx.getTempfiles?.() ?? [], ctx.standbyState?.() !== 'MOUNTED');
      return ok(databaseRoleOf(ctx) === 'PHYSICAL STANDBY' ? [RMAN_ERRORS.RMAN_06139, ...report] : report);
    }
    const point = schemaMoment(moment, ctx);
    if (point === undefined) return failed(ORACLE_ERRORS.ORA_01858);
    const database = recoveryCatalog.locate();
    if (database.ok === false) return failed(...errorLines(database.error));
    const schema = recoveryCatalog.schemaAt(database.value, point);
    return ok(schemaLines(targetConnected === false ? '' : schema.uniqueName, schema.datafiles.map(row => ({
      fileNo: Number(row['FILE#']), sizeBytes: Number(row.BYTES), tablespace: String(row.TABLESPACE_NAME), path: String(row.NAME), rollback: schema.rollbackTablespaces.has(String(row.TABLESPACE_NAME)),
    })), schema.tempfiles.map(row => ({
      fileNo: Number(row['FILE#']), sizeBytes: Number(row.BYTES), tablespace: String(row.TABLESPACE_NAME), path: String(row.NAME), autoextend: Number(row.MAXSIZE ?? 0) > 0, maxSizeBytes: Number(row.MAXSIZE ?? 0) * Number(row.BLOCK_SIZE ?? 0),
    }))));
  }
}

interface SchemaFile {
  readonly fileNo: number;
  readonly sizeBytes: number;
  readonly tablespace: string;
  readonly path: string;
}

const MEGABYTE = 1_048_576;

function schemaMoment(clause: string, ctx: IRmanOracleContext): SchemaMoment | undefined {
  if (clause === '') return null;
  const scn = /^AT\s+SCN\s*=?\s*(\d+)$/i.exec(clause)?.[1];
  if (scn !== undefined) return { scn: Number(scn) };
  const log = /^AT\s+SEQUENCE\s*=?\s*(\d+)/i.exec(clause)?.[1];
  if (log !== undefined) return { scn: ctx.getArchivedLogs?.().find(entry => entry.sequence === Number(log))?.firstScn ?? 0 };
  const time = parseRmanTime(clause.replace(/^AT\s+TIME\s*=?\s*/i, ''), rmanNowMs(ctx), ctx.hostZoneName?.());
  return time === null ? undefined : { time: rmanWall(ctx, time) };
}

function schemaLines(uniqueName: string, datafiles: ReadonlyArray<SchemaFile & { readonly rollback: boolean }>, tempfiles: ReadonlyArray<SchemaFile & { readonly autoextend: boolean; readonly maxSizeBytes: number }>, dictionaryReadable = true): string[] {
  const identity = (file: SchemaFile): string => `${padToWidth(String(file.fileNo), 4)} ${padToWidth(String(Math.round(file.sizeBytes / MEGABYTE)), 8)} ${padToWidth(file.tablespace, 20)}`;
  return [
    `Report of database schema for database with db_unique_name ${uniqueName}`,
    '',
    'List of Permanent Datafiles',
    '===========================',
    'File Size(MB) Tablespace           RB segs Datafile Name',
    '---- -------- -------------------- ------- ------------------------',
    ...datafiles.map(file => `${identity(file)} ${padToWidth(!dictionaryReadable ? '***' : file.rollback ? 'YES' : 'NO', 7)} ${file.path}`),
    '', 'List of Temporary Files', '=======================',
    'File Size(MB) Tablespace           Maxsize(MB) Tempfile Name',
    '---- -------- -------------------- ----------- --------------------',
    ...tempfiles.map(file => `${identity(file)} ${padToWidth(file.autoextend ? String(Math.floor(file.maxSizeBytes / MEGABYTE)) : '0', 11)} ${file.path}`),
    '',
  ];
}
