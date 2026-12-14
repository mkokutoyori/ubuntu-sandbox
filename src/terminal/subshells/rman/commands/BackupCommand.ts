/**
 * BackupCommand — dispatches every BACKUP variant.
 *
 * Modes:
 *   - 'database'              BACKUP DATABASE
 *   - 'archivelog'            BACKUP ARCHIVELOG ALL
 *   - 'tablespace'            BACKUP TABLESPACE <name>
 *   - 'incremental'           BACKUP INCREMENTAL LEVEL 0|1 DATABASE
 *   - 'controlfile'           BACKUP CURRENT CONTROLFILE
 *
 * Optional clauses (parsed from the post-keyword text):
 *   TAG '<x>'      → set the backup tag
 *   FORMAT '<y>'   → override the piece-file path template
 *   DELETE INPUT   → archivelog only: delete consumed archived logs
 */

import { err, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { JobBuilder } from '../job/JobBuilder';
import { RMAN_ERRORS, rmanFailure, rmanMessage } from '../core/RmanMessages';
import type { RmanJob } from '../job/types';
import { parseArchivedLogRange } from '../core/archivedLogRange';
import { RmanTag } from '../values/RmanTag';
import { rmanWall } from '../core/pureUtils';
import { allocatedChannelFormat, allocatedChannelOptions } from '../core/channelAllocation';

export type BackupMode =
  | 'database' | 'archivelog' | 'tablespace' | 'incremental'
  | 'controlfile' | 'datafile' | 'spfile' | 'recoveryArea' | 'backupsets'
  | 'incrementalForRecoverOfCopy' | 'incrementalForRecoverOfCopyNoTag'
  | 'incrementalTablespace' | 'incrementalDatafile'
  | 'copyOfDatabase' | 'copyOfDatafile' | 'copyOfTablespace' | 'datafilecopyAll' | 'datafilecopyName' | 'controlfilecopyAll';

export class BackupCommand implements IRmanCommand<void> {
  readonly name = 'BACKUP';

  constructor(
    private readonly mode: BackupMode,
    private readonly forceCompressed = false,
    private readonly notBackedUpFromArg0 = false,
    private readonly forceAsCopy = false,
  ) {}

  execute(args: string[], cmdCtx: RmanCommandContext): Result<void, RmanError> {
    const { engine } = cmdCtx;
    // Parse options against every captured fragment so trailing TAG / FORMAT /
    // DELETE INPUT / COMPRESSED / FROM SCN clauses are picked up regardless of
    // where the dispatcher pattern slotted them.
    const all = args.join(' ');
    const opts = parseBackupOptions(all);
    const plusAt = all.search(/\bPLUS\s+ARCHIVELOG\b/i);
    const logTag = plusAt < 0 ? undefined : parseBackupOptions(all.slice(plusAt)).tag;
    if (plusAt >= 0) opts.tag = parseBackupOptions(all.slice(0, plusAt)).tag;
    if (this.forceCompressed) opts.compressed = true;
    if (this.forceAsCopy)     opts.asCopy     = true;
    const filesPerSetClauses = all.match(/\bFILESPERSET\s+\d+/gi)?.length ?? 0;
    const defaultType = cmdCtx.config?.snapshot().defaultBackupType;
    if (cmdCtx.explicitBackupType !== true && !opts.asCopy && (this.mode === 'database' || this.mode === 'tablespace' || this.mode === 'datafile')) {
      if (defaultType === 'COMPRESSED BACKUPSET') opts.compressed = true;
      if (defaultType === 'COPY') opts.asCopy = true;
    }
    const clauseCopies = copiesOf(all) ?? cmdCtx.setBackupCopies?.value;
    if (clauseCopies !== undefined && DUPLEX_MODES.has(this.mode) && (clauseCopies < 1 || clauseCopies > 4)) return engine.run(JobBuilder.refused(JobBuilder.backupDatabase({}), rmanMessage(RMAN_ERRORS.RMAN_06411, String(clauseCopies))));
    if (opts.destination !== undefined && opts.format !== undefined) return engine.run(JobBuilder.refused(JobBuilder.backupDatabase({}), rmanMessage(RMAN_ERRORS.RMAN_06018, 'DFORMAT2')));
    if (filesPerSetClauses > 1) return engine.run(JobBuilder.refused(JobBuilder.backupDatabase({}), rmanMessage(RMAN_ERRORS.RMAN_06018, 'FPERSET')));
    if (filesPerSetClauses > 0 && opts.asCopy) return engine.run(JobBuilder.refused(JobBuilder.backupDatabase({}), RMAN_ERRORS.RMAN_06580));
    if (this.notBackedUpFromArg0) {
      const n = Number(args[0]);
      if (Number.isFinite(n)) opts.notBackedUpNTimes = n;
    }

    // CONFIGURE BACKUP OPTIMIZATION ON — was stored/shown by SHOW ALL but
    // never consulted by BACKUP (rapport 10, item #58). Real RMAN's
    // optimization skips a file already covered by a qualifying backup;
    // this simulator's existing equivalent is the explicit NOT BACKED UP
    // n TIMES clause (see RmanJobEngine's own skip check, which already
    // says "just like Oracle's backup optimization does"), so turning
    // optimization on defaults that clause's threshold to 1 rather than
    // adding a second, parallel skip path. An explicit clause always wins.
    const optimizationOn = cmdCtx.config?.snapshot().backupOptimization === true;
    if (optimizationOn && opts.notBackedUpNTimes === undefined) opts.notBackedUpNTimes = 1;

    const keepsLogs = opts.keepUntilTime !== undefined && !opts.keepForever && KEEP_COMPANION_MODES.has(this.mode);
    if (keepsLogs) opts.keepLogs = cmdCtx.ctx.isArchiveLogMode?.() === true ? 'required' : 'none';
    const datafileSetsBefore = this._newestDatafileSetKey(cmdCtx);
    const setsBefore = this._newestSetKey(cmdCtx);
    const systemSet = !keepsLogs && !opts.asCopy && !opts.includeControlfile && !/\bPLUS\s+ARCHIVELOG\b/i.test(all) && cmdCtx.config?.snapshot().controlfileAutobackup !== true && this._backsUpSystemDatafile(args, cmdCtx);

    const tolerances = [...(cmdCtx.setMaxCorrupt ?? new Map<number, number>())]
      .map(([fichier, limite]) => `${fichier}:${limite}`).join(',');
    if (tolerances) opts.maxCorrupt = tolerances;

    const plusArchivelog = /\bPLUS\s+ARCHIVELOG\b/i.test(all);
    const configured = cmdCtx.config?.snapshot();
    const allocatedOptions = allocatedChannelOptions(cmdCtx.userChannels?.values() ?? []);
    if (opts.maxPieceSize === undefined) opts.maxPieceSize = maxPieceSizeBytes(allocatedOptions) ?? maxPieceSizeBytes(configured?.channelOptions.get('') ?? configured?.channelOptions.get('1'));
    const channelFormat = allocatedChannelFormat(allocatedOptions) ?? configured?.channelFormat;
    const rate = channelRateBytes(allocatedOptions) ?? channelRateBytes(configured?.channelOptions.get('') ?? configured?.channelOptions.get('1'));
    if (opts.format === undefined && channelFormat !== undefined && this.mode !== 'controlfile' && this.mode !== 'spfile') opts.format = channelFormat;

    // Tablespaces exclus via CONFIGURE EXCLUDE FOR TABLESPACE — appliqués
    // automatiquement à BACKUP DATABASE / INCREMENTAL DATABASE.
    const excluded = [...(cmdCtx.config?.snapshot().excludedTablespaces ?? [])];

    const leadingControlfile = opts.includeControlfile === true && !opts.asCopy && (this.mode === 'database' || this.mode === 'tablespace' || this.mode === 'datafile');
    const maxSetSize = maxSetSizeBytes(all) ?? maxSetSizeBytes(`MAXSETSIZE ${configured?.maxSetSize ?? 'UNLIMITED'}`);
    const sectionSize = sectionSizeBytes(all);
    const filesPerSet = filesPerSetOf(all);
    const perFile = this.mode === 'datafile' || this.mode === 'tablespace';
    const sectioned = (job: RmanJob): RmanJob => (sectionSize !== undefined && (perFile || this.mode === 'database') ? JobBuilder.withSectionSize(job, sectionSize) : opts.maxPieceSize !== undefined && perFile && !opts.asCopy ? JobBuilder.splitIntoPieces(job) : job);
    const sized = (job: RmanJob): RmanJob => (maxSetSize !== undefined && ['database', 'tablespace', 'datafile', 'incremental', 'incrementalTablespace', 'incrementalDatafile'].includes(this.mode) ? JobBuilder.withMaxSetSize(job, maxSetSize) : job);
    const explicitCopies = copiesOf(all) ?? cmdCtx.setBackupCopies?.value;
    const duplex = opts.asCopy === true || !DUPLEX_MODES.has(this.mode) ? 1 : explicitCopies ?? (this.mode === 'archivelog' ? configured?.archivelogBackupCopies : configured?.datafileBackupCopies) ?? 1;
    const duplexed = (job: RmanJob): RmanJob => (duplex > 1 ? JobBuilder.withDuplex(job, duplex, opts.formats ?? []) : job);
    const grouped = (job: RmanJob): RmanJob => (filesPerSet !== undefined && filesPerSet > 0 && SET_GROUPING_MODES.has(this.mode) ? JobBuilder.withFilesPerSet(job, filesPerSet) : job);
    const throttled = (job: RmanJob): RmanJob => (rate !== undefined && !opts.asCopy ? JobBuilder.withRate(job, rate) : job);
    const placed = (job: RmanJob): RmanJob => (opts.destination === undefined ? job : JobBuilder.withDestination(job, opts.destination));
    const run = (job: RmanJob): Result<void, RmanError> => engine.run(placed(throttled(duplexed(grouped(sectioned(sized(keepsLogs || systemSet ? JobBuilder.withBanner(job, { start: true, finish: false }) : leadingControlfile ? JobBuilder.withBanner(JobBuilder.continuingSet(job), { start: false, finish: true }) : job)))))));
    if (leadingControlfile) {
      opts.tag ??= RmanTag.generate(rmanWall(cmdCtx.ctx)).label;
      const first = engine.run(placed(JobBuilder.withBanner(JobBuilder.backupControlfile({ tag: opts.tag, format: opts.format }), { start: true, finish: false })));
      if (!first.ok || engine.lastRunFailed()) return first;
    }
    let result: Result<void, RmanError>;
    const withArchivedLogs = (middle: () => Result<void, RmanError>): Result<void, RmanError> => {
      if (!plusArchivelog) return middle();
      const before = run(JobBuilder.backupArchivelog({ deleteInput: opts.deleteInput, format: opts.format, tag: logTag, archiveCurrent: true }));
      if (!before.ok) return before;
      const main = middle();
      if (!main.ok) return main;
      const after = run(JobBuilder.backupArchivelog({ deleteInput: opts.deleteInput, format: opts.format, tag: logTag, archiveCurrent: true, notBackedUpNTimes: 1 }));
      return after.ok ? main : after;
    };
    switch (this.mode) {
      case 'database': {
        result = withArchivedLogs(() => run(JobBuilder.backupDatabase({ ...opts, excludeTablespaces: excluded })));
        if (!result.ok) return result;
        break;
      }
      case 'archivelog': {
        const range = parseArchivedLogRange(all);
        const ranged = Object.values(range).some(value => value !== undefined);
        result = run(JobBuilder.backupArchivelog({ ...opts, range, archiveCurrent: !ranged }));
        break;
      }
      case 'tablespace': {
        // args[0] = "USERS" ou "SYSTEM, USERS, SYSAUX" (séparateur virgule)
        const list = (args[0] ?? 'USERS').split(',').map(s => s.trim()).filter(Boolean);
        result = withArchivedLogs(() => run(JobBuilder.backupTablespace(list, opts)));
        break;
      }
      // BACKUP INCREMENTAL LEVEL n FOR RECOVER OF COPY [WITH TAG 't'] DATABASE
      // Le premier tour n'a aucune copie a mettre a jour : RMAN prend
      // alors une COPIE IMAGE de niveau 0, et ne bascule en niveau 1
      // qu'une fois la copie posee. C'est le moteur qui decide, parce
      // que lui seul lit le catalogue.
      case 'incrementalForRecoverOfCopy':
      case 'incrementalForRecoverOfCopyNoTag': {
        const avecEtiquette = this.mode === 'incrementalForRecoverOfCopy';
        const level = (args[0] === '0' ? 0 : 1) as 0 | 1;
        const etiquette = avecEtiquette ? args[1] : undefined;
        const reste = args.slice(avecEtiquette ? 2 : 1).join(' ');
        const clauseOpts = parseBackupOptions(reste);
        if (etiquette) clauseOpts.tag = etiquette;
        clauseOpts.forRecoverOfCopy = true;
        result = run(JobBuilder.backupIncremental(level, clauseOpts));
        break;
      }
      case 'incremental':
      case 'incrementalTablespace':
      case 'incrementalDatafile': {
        const requested = Number(args[0]);
        const cumulative = (args[1] ?? '').toUpperCase() === 'CUMULATIVE';
        const clauseOpts = parseBackupOptions(args.slice(1).join(' '));
        if (clauseOpts.format === undefined) clauseOpts.format = opts.format;
        clauseOpts.cumulative = cumulative || clauseOpts.cumulative;
        if (optimizationOn && clauseOpts.notBackedUpNTimes === undefined) clauseOpts.notBackedUpNTimes = 1;
        const scopeArg = args.slice(1).find(arg => arg !== undefined && arg.toUpperCase() !== 'CUMULATIVE' && /^[\w$#]+(?:\s*,\s*[\w$#]+)*$/.test(arg.trim()));
        const tablespaces = this.mode === 'incrementalTablespace' && scopeArg ? scopeArg.split(',').map(name => name.trim()) : undefined;
        const fileNos = this.mode === 'incrementalDatafile' && scopeArg ? scopeArg.split(',').map(no => Number(no.trim())) : undefined;
        const covered = new Set<number>();
        const snapshot = cmdCtx.catalog.listAll();
        if (snapshot.ok) {
          for (const set of snapshot.value.sets) {
            if (set.type === 'FULL' || set.type === 'INCREMENTAL_0') for (const entry of set.datafiles) covered.add(entry.fileNo);
          }
        }
        const scoped = cmdCtx.ctx.getDatafiles().filter(df =>
          (tablespaces === undefined || tablespaces.some(name => name.toUpperCase() === df.tablespace.toUpperCase()))
          && (fileNos === undefined || fileNos.includes(df.fileNo)));
        const filesWithoutParent = requested === 1 ? scoped.map(df => df.fileNo).filter(fileNo => !covered.has(fileNo)) : [];
        const level = filesWithoutParent.length > 0 ? 0 : requested;
        result = run(JobBuilder.backupIncremental(level, { ...clauseOpts, tablespaces, fileNos, filesWithoutParent }));
        break;
      }
      case 'controlfile':
        result = run(JobBuilder.backupControlfile(opts));
        break;
      case 'datafile': {
        // args[0] = "4" ou "1,2,3" (séparateur virgule)
        const list = (args[0] ?? '1').split(',')
          .map(s => Number(s.trim()))
          .filter(n => Number.isFinite(n));
        result = withArchivedLogs(() => run(JobBuilder.backupDatafile(list.length > 0 ? list : [1], opts)));
        break;
      }
      case 'backupsets': {
        const selection = args[0] ?? 'ALL';
        const fromTag = /^FROM TAG\s+(?:'([^']+)'|"([^"]+)"|([\w$#]+))/i.exec(selection);
        result = run(JobBuilder.backupBackupsets({
          keys: /^\d/.test(selection) ? selection.split(',').map(key => Number(key.trim())) : undefined,
          fromTag: fromTag === null ? undefined : fromTag[1] ?? fromTag[2] ?? fromTag[3],
          completed: /^COMPLETED\b/i.test(selection) ? selection : undefined,
          notBackedUpNTimes: opts.notBackedUpNTimes, deleteInput: opts.deleteInput, format: opts.format, destination: opts.destination,
        }));
        break;
      }
      case 'recoveryArea': {
        const snapshot = cmdCtx.catalog.listAll();
        if (snapshot.ok === false) return snapshot;
        if ((cmdCtx.ctx.getArchivedLogs?.() ?? []).length > 0 || snapshot.value.sets.some(set => set.type !== 'CONTROLFILECOPY')) {
          return err(rmanFailure(RMAN_ERRORS.RMAN_01009_UNKNOWN_COMMAND, all.trim()));
        }
        result = run(JobBuilder.backupRecoveryArea(opts));
        break;
      }
      case 'copyOfDatabase':
        result = run(JobBuilder.backupCopies({ scope: 'database', tag: opts.tag, format: opts.format }));
        break;
      case 'copyOfDatafile':
        result = run(JobBuilder.backupCopies({ scope: 'datafile', fileNos: (args[0] ?? '').split(',').map(no => Number(no.trim())), tag: opts.tag, format: opts.format }));
        break;
      case 'copyOfTablespace':
        result = run(JobBuilder.backupCopies({ scope: 'tablespace', tablespaces: (args[0] ?? '').split(',').map(name => name.trim()), tag: opts.tag, format: opts.format }));
        break;
      case 'datafilecopyAll':
        result = run(JobBuilder.backupCopies({ scope: 'all', tag: opts.tag, format: opts.format }));
        break;
      case 'datafilecopyName':
        result = run(JobBuilder.backupCopies({ scope: 'name', copyPath: args[0], tag: opts.tag, format: opts.format }));
        break;
      case 'controlfilecopyAll':
        result = run(JobBuilder.backupCopies({ scope: 'controlfile', tag: opts.tag, format: opts.format }));
        break;
      case 'spfile':
        result = run(JobBuilder.backupSpfile(opts));
        break;
    }

    const succeeded = result.ok && !engine.lastRunFailed();
    if (succeeded && keepsLogs) {
      const companions = this._keepCompanions(cmdCtx, opts);
      if (!companions.ok) return companions;
    }
    if (systemSet) {
      if (!succeeded || this._newestDatafileSetKey(cmdCtx) === datafileSetsBefore) return result;
      const snapshot = cmdCtx.catalog.listAll();
      const main = snapshot.ok ? [...snapshot.value.sets].reverse().find(set => set.datafiles.length > 0) : undefined;
      const companion = engine.run(placed(JobBuilder.withBanner(JobBuilder.backupControlfile({ tag: opts.tag ?? main?.tag.label, format: opts.format, withSpfile: true, continuesSet: true }), { start: false, finish: true })));
      if (!companion.ok) return companion;
    }

    // Controlfile autobackup — fires automatically after a successful
    // BACKUP DATABASE / TABLESPACE / DATAFILE / ARCHIVELOG / INCREMENTAL
    // when CONFIGURE CONTROLFILE AUTOBACKUP ON. Mirrors real Oracle's
    // behaviour. Self-trigger is guarded by `params.what === 'controlfile'`
    // so the autobackup doesn't recurse.
    if (succeeded && this._newestSetKey(cmdCtx) !== setsBefore && cmdCtx.config?.snapshot().controlfileAutobackup === true) {
      const autobackupFormat = cmdCtx.config.snapshot().controlfileAutobackupFormat;
      engine.run(JobBuilder.autobackupControlfile(autobackupFormat === '%F' ? {} : { format: autobackupFormat }));
    }
    return result;
  }

  private _newestSetKey(cmdCtx: RmanCommandContext): number {
    const snapshot = cmdCtx.catalog.listAll();
    return snapshot.ok ? Math.max(0, ...snapshot.value.sets.map(set => set.bsKey)) : 0;
  }

  private _newestDatafileSetKey(cmdCtx: RmanCommandContext): number {
    const snapshot = cmdCtx.catalog.listAll();
    return snapshot.ok ? Math.max(0, ...snapshot.value.sets.filter(set => set.datafiles.length > 0).map(set => set.bsKey)) : 0;
  }

  private _backsUpSystemDatafile(args: string[], cmdCtx: RmanCommandContext): boolean {
    if (this.mode === 'database') return true;
    if (this.mode === 'tablespace') return (args[0] ?? '').split(',').some(name => name.trim().toUpperCase() === 'SYSTEM');
    if (this.mode === 'datafile') return (args[0] ?? '').split(',').some(fileNo => Number(fileNo.trim()) === 1);
    return false;
  }

  private _keepCompanions(cmdCtx: RmanCommandContext, opts: BackupOptions): Result<void, RmanError> {
    const snapshot = cmdCtx.catalog.listAll();
    if (snapshot.ok === false) return err(snapshot.error);
    const main = [...snapshot.value.sets].reverse().find(set => set.datafiles.length > 0);
    const common = { tag: opts.tag ?? main?.tag.label, keepUntilTime: opts.keepUntilTime, keepLogs: opts.keepLogs };
    const placed = (job: RmanJob): RmanJob => (opts.destination === undefined ? job : JobBuilder.withDestination(job, opts.destination));
    if (opts.keepLogs === 'required') {
      const fromScn = main === undefined ? undefined : Math.min(...main.datafiles.map(file => file.ckpScn.value));
      const logs = cmdCtx.engine.run(placed(JobBuilder.withBanner(JobBuilder.backupArchivelog({ ...common, archiveCurrent: true, fromScn }), { start: false, finish: false })));
      if (!logs.ok) return logs;
    }
    const spfile = cmdCtx.engine.run(placed(JobBuilder.withBanner(JobBuilder.backupSpfile(common), { start: false, finish: false })));
    if (!spfile.ok) return spfile;
    return cmdCtx.engine.run(placed(JobBuilder.withBanner(JobBuilder.backupControlfile(common), { start: false, finish: true })));
  }
}

const KEEP_COMPANION_MODES: ReadonlySet<BackupMode> = new Set<BackupMode>([
  'database', 'tablespace', 'datafile', 'incremental', 'incrementalTablespace', 'incrementalDatafile',
]);

/** Parse optional clauses from the trailing text of a BACKUP command. */
export interface BackupOptions {
  tag?: string; format?: string; destination?: string; deleteInput?: boolean;
  compressed?: boolean; fromScn?: number;
  keepForever?: boolean; keepUntilTime?: string; keepLogs?: 'required' | 'none';
  cumulative?: boolean; maxPieceSize?: number;
  encrypted?: boolean; notBackedUpNTimes?: number;
  formats?: ReadonlyArray<string>; asCopy?: boolean; maxCorrupt?: string; forRecoverOfCopy?: boolean; includeControlfile?: boolean; skipReadOnly?: boolean; skipOffline?: boolean; notBackedUpSince?: string;
}

export function channelRateBytes(text: string | undefined): number | undefined {
  return sizeBytes(/\bRATE\s+(\d+)\s*([KMG])?/i.exec(text ?? ''));
}

export function maxPieceSizeBytes(text: string | undefined): number | undefined {
  return sizeBytes(/\bMAXPIECESIZE\s+(\d+)\s*([KMG])?/i.exec(text ?? ''));
}

const DUPLEX_MODES: ReadonlySet<BackupMode> = new Set<BackupMode>(['database', 'tablespace', 'datafile', 'archivelog', 'incremental', 'incrementalTablespace', 'incrementalDatafile']);

const SET_GROUPING_MODES: ReadonlySet<BackupMode> = new Set<BackupMode>(['database', 'tablespace', 'datafile', 'incremental', 'incrementalTablespace', 'incrementalDatafile']);

export function copiesOf(text: string): number | undefined {
  const match = /\bCOPIES\s+(\d+)/i.exec(text);
  return match === null ? undefined : Number(match[1]);
}

export function filesPerSetOf(text: string): number | undefined {
  const match = /\bFILESPERSET\s+(\d+)/i.exec(text);
  return match === null ? undefined : Number(match[1]);
}

export function sectionSizeBytes(text: string | undefined): number | undefined {
  return sizeBytes(/\bSECTION\s+SIZE\s+(\d+)\s*([KMGT])?/i.exec(text ?? ''));
}

export function maxSetSizeBytes(text: string | undefined): number | undefined {
  return sizeBytes(/\b(?:MAXSETSIZE\s+TO\s+|MAXSETSIZE\s+)(\d+)\s*([KMGT])?/i.exec(text ?? ''));
}

function sizeBytes(match: RegExpExecArray | null): number | undefined {
  if (match === null) return undefined;
  const unit = match[2]?.toUpperCase();
  return Number(match[1]) * (unit === 'T' ? 1024 ** 4 : unit === 'G' ? 1024 ** 3 : unit === 'M' ? 1024 ** 2 : unit === 'K' ? 1024 : 1);
}

export function parseBackupOptions(text: string): BackupOptions {
  const out: BackupOptions = {};
  const tagMatch = text.match(/\bTAG\s+(?:'([^']+)'|"([^"]+)"|([A-Za-z][\w$#]*))/i);
  if (tagMatch) out.tag = (tagMatch[1] ?? tagMatch[2] ?? tagMatch[3]).toUpperCase();
  const fmtMatch = text.match(/\bFORMAT\s+((?:'[^']+'|"[^"]+")(?:\s*,\s*(?:'[^']+'|"[^"]+"))*)/i);
  if (fmtMatch) {
    const formats = [...fmtMatch[1].matchAll(/'([^']+)'|"([^"]+)"/g)].map(match => match[1] ?? match[2]);
    out.format = formats[0];
    out.formats = formats;
  }
  const destinationMatch = text.match(/\bTO\s+DESTINATION\s+(?:'([^']*)'|"([^"]*)")/i);
  if (destinationMatch) out.destination = destinationMatch[1] ?? destinationMatch[2];
  if (/\bDELETE\s+INPUT\b/i.test(text)) out.deleteInput = true;
  if (/\bCOMPRESSED\b/i.test(text))     out.compressed = true;
  const scnMatch = text.match(/\bFROM\s+SCN\s+(\d+)/i);
  if (scnMatch) out.fromScn = Number(scnMatch[1]);
  if (/\bKEEP\s+FOREVER\b/i.test(text)) out.keepForever = true;
  const keepUntil = text.match(/\bKEEP\s+UNTIL\s+TIME\s+(?:'([^']+)'|"([^"]+)")/i);
  if (keepUntil) out.keepUntilTime = keepUntil[1] ?? keepUntil[2];
  if (/\bCUMULATIVE\b/i.test(text)) out.cumulative = true;
  if (/\bINCLUDE\s+CURRENT\s+CONTROLFILE\b/i.test(text)) out.includeControlfile = true;
  if (/\bSKIP\s+READONLY\b/i.test(text)) out.skipReadOnly = true;
  if (/\bSKIP\s+OFFLINE\b/i.test(text)) out.skipOffline = true;
  const since = text.match(/\bNOT\s+BACKED\s+UP\s+SINCE\s+TIME\s+(?:'([^']+)'|"([^"]+)")/i);
  if (since) out.notBackedUpSince = since[1] ?? since[2];
  if (/\bENCRYPTED\b/i.test(text))  out.encrypted = true;
  if (/\bAS\s+COPY\b/i.test(text))  out.asCopy   = true;
  const notBackedUp = text.match(/\bNOT\s+BACKED\s+UP\s+(\d+)\s+TIMES\b/i);
  if (notBackedUp) out.notBackedUpNTimes = Number(notBackedUp[1]);
  const maxSize = maxPieceSizeBytes(text);
  if (maxSize !== undefined) out.maxPieceSize = maxSize;
  return out;
}
