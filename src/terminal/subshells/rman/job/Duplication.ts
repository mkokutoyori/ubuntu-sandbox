import { ChannelSessions } from '../core/channelSessions';
import type { FileRenaming, MountedDatabaseDescription } from '@/adapters/OracleDatabaseDuplication';
import type { ShippedDatabaseFile } from '@/database/oracle/ShippedDatabaseFile';
import { ORACLE_ERRORS, missingDatafilePath, missingFileOsLines, oracleError, oracleErrorCode, passwordFilePath } from '@/database/oracle/OracleConfig';
import { controlFileBody, parseControlFileImage } from '@/database/oracle/storage/ControlFileImage';
import { parseRedoStream } from '@/database/oracle/storage/RedoStream';
import type { BackupSet } from '../catalog/types';
import { sgaBlock } from '../commands/InstanceControlCommands';
import { imageCopyBody, parseBackupPieceImage } from '../core/BackupPieceImage';
import { datafileCheckpointScn, rollForward, type RedoSource } from '../core/mediaRecovery';
import { newestSupplierOf } from '../core/restoreSuppliers';
import { formatElapsed, formatOracleDate, oracleStamp, rmanNowMs, rmanWall, simulateBackupElapsedMs } from '../core/pureUtils';
import { ok, err, type Result } from '../core/Result';
import { rmanErrorMessage, type RmanError } from '../core/RmanError';
import { RMAN_CURRENT_LOG_ARCHIVED, RMAN_ERRORS, rmanMessage, rmanStack } from '../core/RmanMessages';
import type { ArchivedLogRecord, DatafileInfo, IRmanOracleContext } from '../integration/IRmanOracleContext';

export interface DuplicationRequest {
  readonly standby: boolean;
  readonly databaseName?: string;
  readonly fromActive: boolean;
  readonly doRecover: boolean;
  readonly noFilenameCheck: boolean;
  readonly noOpen: boolean;
  readonly untilScn?: number;
  readonly fileNameConvert: readonly string[];
  readonly newNames: ReadonlyMap<number, string>;
}

export interface DuplicationPort {
  readonly target: IRmanOracleContext;
  readonly auxiliary: IRmanOracleContext;
  readonly channels: number;
  readonly targetSidOf: (channel: string) => number;
  readonly backupSets: readonly BackupSet[];
  readonly resetlogsIdOf: (log: ArchivedLogRecord) => number | undefined;
  readonly archivedLogs: () => readonly ArchivedLogRecord[];
  readonly untilRefusal: RmanError | null;
  say(line: string): void;
}

interface NamedDatafile extends DatafileInfo {
  readonly auxiliaryPath: string;
}

interface ReceivedLog {
  readonly record: ArchivedLogRecord;
  readonly path: string;
  readonly shipped: boolean;
}

class DuplicationFailure extends Error {
  constructor(readonly lines: readonly string[]) { super(lines.join('\n')); }
}

const RESTORE_CANCELLED = 'dbms_backup_restore.restoreCancel() failed';
const CONTROL_FILE_LIMITS = [
  '  MAXLOGFILES     16', '  MAXLOGMEMBERS      3', '  MAXDATAFILES      100', '  MAXINSTANCES     8', '  MAXLOGHISTORY      292',
] as const;
const MEGABYTE = 1_048_576;

const paddedFile = (fileNo: number): string => String(fileNo).padStart(5, '0');
const sqlText = (value: string): string => value.replaceAll("'", "''");

function convertedPath(path: string, pairs: readonly string[]): string {
  for (let index = 0; index + 1 < pairs.length; index += 2) {
    if (path.includes(pairs[index])) return path.replace(pairs[index], pairs[index + 1]);
  }
  return path;
}

function patternsOf(parameter: string | undefined): string[] {
  return (parameter ?? '').split(',').map((part) => part.trim().replace(/^['"]|['"]$/g, '')).filter((part) => part !== '');
}

export class Duplication {
  private readonly channelNames: readonly string[];
  private readonly auxiliaryChannels: ChannelSessions;
  private readonly originalName: string;
  private readonly originalUniqueName: string;
  private channelsOpen = false;
  private targetChannelsOpen = false;
  private parametersChanged = false;
  private spfileCreated = false;
  private copyRecid = 1;
  private description: MountedDatabaseDescription | null = null;

  constructor(private readonly request: DuplicationRequest, private readonly port: DuplicationPort) {
    this.auxiliaryChannels = new ChannelSessions(port.auxiliary);
    this.channelNames = Array.from({ length: port.channels }, (_, index) => `ORA_AUX_DISK_${index + 1}`);
    this.originalName = (port.auxiliary.getSpfileParam('db_name') ?? port.auxiliary.dbName).toUpperCase();
    this.originalUniqueName = port.auxiliary.getSpfileParam('db_unique_name') ?? this.originalName;
  }

  run(): Result<void, RmanError> {
    try {
      this.preliminaries();
      if (this.request.standby) this.duplicateForStandby();
      else this.duplicateDatabase();
      return ok(undefined);
    } catch (failure) {
      if (!(failure instanceof DuplicationFailure)) throw failure;
      this.restoreAuxiliaryParameters();
      return err(rmanStack(RMAN_ERRORS.RMAN_05501, ...failure.lines));
    }
  }

  private preliminaries(): void {
    const { auxiliary, target } = this.port;
    const state = auxiliary.getInstanceState?.() ?? 'NOMOUNT';
    if (state === 'SHUTDOWN') {
      throw new DuplicationFailure([RMAN_ERRORS.RMAN_06403, rmanMessage(RMAN_ERRORS.RMAN_04006_AUXILIARY, ORACLE_ERRORS.ORA_01034), ORACLE_ERRORS.ORA_27101, ...missingFileOsLines(4376)]);
    }
    this.openChannels();
    if (state !== 'NOMOUNT') throw new DuplicationFailure([RMAN_ERRORS.RMAN_05500]);
    if (this.port.untilRefusal !== null) throw new DuplicationFailure(rmanErrorMessage(this.port.untilRefusal).split('\n'));
    if (this.request.untilScn === undefined && target.archiveCurrentLog?.() === true) this.port.say(RMAN_CURRENT_LOG_ARCHIVED);
    const requested = this.request.databaseName?.toUpperCase();
    if (requested !== undefined && requested !== this.originalName) {
      throw new DuplicationFailure([rmanMessage(RMAN_ERRORS.RMAN_05520, this.originalName, requested)]);
    }
    if (this.request.fromActive && auxiliary.netServiceName?.() === undefined) throw new DuplicationFailure([RMAN_ERRORS.RMAN_06217]);
  }

  private duplicateDatabase(): void {
    this.createSpfileWhenAbsent();
    const files = this.namedDatafiles();
    this.takeTargetIdentity(files);
    this.mountAuxiliary('ALTER DATABASE MOUNT');
    this.port.say('database mounted');
    this.refuseConflicts(files);
    const until = this.restoreAndRecover(files);
    if (until.received.some((log) => log.shipped) && this.request.fromActive) this.deleteReceivedLogs(until.received);
    this.takeOwnIdentity(files);
    if (!this.request.noOpen) this.openAuxiliary();
  }

  private duplicateForStandby(): void {
    if (this.request.fromActive) this.sendPasswordFile();
    const files = this.namedDatafiles();
    this.receiveStandbyControlFile(files);
    this.mountStandby();
    this.refuseConflicts(files);
    const { received } = this.restoreAndRecover(files);
    if (this.request.fromActive && received.length > 0) this.deleteReceivedLogs(received);
  }

  private openChannels(): void {
    if (this.channelsOpen) {
      this.channelNames.forEach((name) => this.port.say(`using channel ${name}`));
      return;
    }
    this.channelsOpen = true;
    this.announceChannels(this.channelNames);
  }

  private sidOf(channel: string): number {
    return channel.startsWith('ORA_AUX_') ? this.auxiliaryChannels.sidOf(channel) : this.port.targetSidOf(channel);
  }

  private announceChannels(names: readonly string[]): void {
    names.forEach((name) => {
      this.port.say(`allocated channel: ${name}`);
      this.port.say(`channel ${name}: SID=${this.sidOf(name)} device type=DISK`);
    });
  }

  private memoryScript(...body: readonly string[]): void {
    ['', 'contents of Memory Script:', '{', ...body, '}', 'executing Memory Script', ''].forEach((line) => this.port.say(line));
  }

  private asScriptFailure(lines: readonly string[]): DuplicationFailure {
    return new DuplicationFailure([rmanMessage(RMAN_ERRORS.RMAN_03015, 'Memory Script'), ...lines]);
  }

  private runOnAuxiliary(statement: string): readonly string[] {
    const outcome = this.port.auxiliary.runSqlStatement?.(statement) ?? { ok: false as const, error: ORACLE_ERRORS.ORA_01034 };
    if (outcome.ok === false) throw this.asScriptFailure(outcome.error.split('\n'));
    const failed = outcome.lines.findIndex((line) => oracleErrorCode(line) !== undefined && /^ORA-/.test(line));
    if (failed >= 0 && !/^STARTUP\b|^SHUTDOWN\b/i.test(statement)) throw this.asScriptFailure(outcome.lines.slice(failed));
    return outcome.lines;
  }

  private statementOnAuxiliary(statement: string): void {
    this.runOnAuxiliary(statement);
    this.port.say(`sql statement: ${statement}`);
  }

  private shutAuxiliaryDown(): void {
    this.runOnAuxiliary('SHUTDOWN IMMEDIATE');
    this.port.say('');
    this.port.say('Oracle instance shut down');
    this.channelsOpen = false;
  }

  private startAuxiliary(force: boolean): void {
    const report = this.runOnAuxiliary(force ? 'STARTUP FORCE NOMOUNT' : 'STARTUP NOMOUNT');
    if (this.port.auxiliary.getInstanceState?.() === 'SHUTDOWN') throw this.asScriptFailure(report);
    ['Oracle instance started', ...sgaBlock(report)].forEach((line) => this.port.say(line));
    this.channelsOpen = false;
  }

  private createSpfileWhenAbsent(): void {
    if ((this.port.auxiliary.getSpfileParam('spfile') ?? '') !== '') return;
    this.memoryScript('   sql clone "create spfile from memory";');
    this.statementOnAuxiliary('create spfile from memory');
    this.spfileCreated = true;
    this.memoryScript('   shutdown clone immediate;', '   startup clone nomount;');
    this.shutAuxiliaryDown();
    ['', 'connected to auxiliary database (not started)'].forEach((line) => this.port.say(line));
    this.startAuxiliary(false);
  }

  private setParameterLines(parameter: string, value: string, comment: string): string[] {
    return [`   sql clone "alter system set  ${parameter} = `, ` ''${value}'' comment=`, ` ''${comment}'' scope=spfile";`];
  }

  private setParameter(parameter: string, value: string, comment: string): void {
    this.runOnAuxiliary(`alter system set ${parameter} = '${sqlText(value)}' comment = '${comment}' scope=spfile`);
    this.port.say(`sql statement: alter system set  ${parameter} =  ''${value}'' comment= ''${comment}'' scope=spfile`);
  }

  private get serviceName(): string { return this.port.target.netServiceName?.() ?? this.port.target.dbName; }

  private takeTargetIdentity(files: readonly NamedDatafile[]): void {
    const comment = 'Modified by RMAN duplicate';
    const targetName = this.port.target.dbName.toUpperCase();
    const piece = this.request.fromActive ? null : this.controlFilePiece();
    this.memoryScript(
      ...this.setParameterLines('db_name', targetName, comment),
      ...this.setParameterLines('db_unique_name', this.originalUniqueName, comment),
      '   shutdown clone immediate;', '   startup clone force nomount',
      this.request.fromActive ? `   restore clone from service  '${this.serviceName}' primary controlfile;` : '   restore clone primary controlfile;',
      '   alter clone database mount;');
    this.setParameter('db_name', targetName, comment);
    this.port.say('');
    this.setParameter('db_unique_name', this.originalUniqueName, comment);
    this.parametersChanged = true;
    this.shutAuxiliaryDown();
    this.port.say('');
    this.startAuxiliary(true);
    this.port.say('');
    this.receiveControlFile(files, piece, true);
    this.port.say('');
  }

  private receiveStandbyControlFile(files: readonly NamedDatafile[]): void {
    const piece = this.request.fromActive ? null : this.controlFilePiece();
    this.memoryScript(this.request.fromActive ? `   restore clone from service  '${this.serviceName}' standby controlfile;` : '   restore clone standby controlfile;');
    this.receiveControlFile(files, piece, false);
  }

  private mountStandby(): void {
    const statement = 'alter database mount standby database';
    this.memoryScript(`   sql clone '${statement}';`);
    this.statementOnAuxiliary(statement);
  }

  private mountAuxiliary(statement: string): void { this.runOnAuxiliary(statement); }

  private controlFilePiece(): BackupSet | null {
    return [...this.port.backupSets]
      .filter((set) => (set.type === 'CONTROLFILE' || set.autobackup === true) && set.pieces.some((piece) => piece.status === 'AVAILABLE'))
      .sort((left, right) => right.completionTime - left.completionTime || right.bsKey - left.bsKey)[0] ?? null;
  }

  private restoring(work: () => void): void {
    this.port.say(`Starting restore at ${this.today()}`);
    this.openChannels();
    this.port.say('');
    work();
    this.port.say(`Finished restore at ${this.today()}`);
  }

  private today(): string { return formatOracleDate(rmanWall(this.port.auxiliary)); }

  private receiveControlFile(files: readonly NamedDatafile[], set: BackupSet | null, becomesNewDatabase: boolean): void {
    const description = this.port.target.describeMountedDatabase?.() ?? null;
    this.description = description;
    if (description === null) throw this.asScriptFailure([ORACLE_ERRORS.ORA_01507]);
    const [channel] = this.channelNames;
    const paths = this.port.auxiliary.getControlFilePaths?.() ?? [];
    this.restoring(() => {
      this.port.say(`channel ${channel}: starting datafile backup set restore`);
      if (this.request.fromActive) this.port.say(`channel ${channel}: using network backup set from service ${this.serviceName}`);
      this.port.say(`channel ${channel}: restoring control file`);
      const body = this.request.fromActive ? this.activeControlFile() : this.backedUpControlFile(set, channel);
      const image = parseControlFileImage(body);
      paths.forEach((path, index) => this.send({
        kind: 'CONTROLFILE', fileNo: 0, path, tablespace: '', tablespaceType: 'CONTROLFILE', sizeBytes: body.length, body: image === null ? body : controlFileBody(index, image),
        ...(index === 0 ? { database: { ...description, becomesNewDatabase, renamedFiles: this.renamedFiles(files, description) } } : {}),
      }));
      this.port.say(`channel ${channel}: restore complete, elapsed time: ${this.spend(1)}`);
      paths.forEach((path) => this.port.say(`output file name=${path}`));
    });
  }

  private activeControlFile(): string {
    const [path] = this.port.target.getControlFilePaths?.() ?? [];
    return path === undefined ? '' : this.readTargetFile(path);
  }

  private backedUpControlFile(set: BackupSet | null, channel: string): string {
    const piece = set?.pieces.find((candidate) => candidate.status === 'AVAILABLE');
    if (piece === undefined) throw this.asScriptFailure([RMAN_ERRORS.RMAN_06026_ABORT, RMAN_ERRORS.RMAN_06024]);
    this.port.say(`channel ${channel}: reading from backup piece ${piece.path}`);
    const text = this.readPiece(piece.path, channel);
    if (text === null || parseControlFileImage(text) === null) throw this.asScriptFailure([RMAN_ERRORS.RMAN_06026_ABORT, RMAN_ERRORS.RMAN_06024]);
    this.port.say(`channel ${channel}: piece handle=${piece.path} tag=${piece.tag.label}`);
    this.port.say(`channel ${channel}: restored backup piece 1`);
    return text;
  }

  private readPiece(path: string, channel: string): string | null {
    const read = this.port.auxiliary.readServerFile?.(path);
    if (read?.ok === true) return read.value;
    const reason = read?.ok === false ? rmanErrorMessage(read.error).split('\n') : [];
    [`channel ${channel}: ${oracleError(ORACLE_ERRORS.ORA_19870, path)}`, ...reason, ''].forEach((line) => this.port.say(line));
    return null;
  }

  private readTargetFile(path: string): string {
    const read = this.port.target.readServerFile?.(path);
    if (read?.ok === true) return read.value;
    throw this.asScriptFailure(read?.ok === false ? rmanErrorMessage(read.error).split('\n') : [oracleError(ORACLE_ERRORS.ORA_19505, path)]);
  }

  private send(file: Omit<ShippedDatabaseFile, 'fromDbUniqueName'>): string {
    const { auxiliary, target } = this.port;
    const sent = auxiliary.receiveDatafile?.({ ...file, fromDbUniqueName: target.getSpfileParam('db_unique_name') ?? target.dbName });
    if (sent === undefined) throw this.asScriptFailure([ORACLE_ERRORS.ORA_01034]);
    if (sent.ok === true) return sent.value;
    const reason = rmanErrorMessage(sent.error).split('\n');
    if (file.kind !== 'DATAFILE') throw this.asScriptFailure(reason);
    this.port.say(RESTORE_CANCELLED);
    throw this.asScriptFailure(this.request.fromActive
      ? [ORACLE_ERRORS.ORA_19660, oracleError(ORACLE_ERRORS.ORA_19661, file.fileNo), oracleError(ORACLE_ERRORS.ORA_19849, this.serviceName), ...reason]
      : reason);
  }

  private spend(seconds: number): string {
    this.port.auxiliary.spendHostTime?.(seconds * 1000);
    return formatElapsed(seconds * 1000);
  }

  private namedDatafiles(): NamedDatafile[] {
    const pairs = this.datafilePatterns;
    return this.port.target.getDatafiles().map((file) => ({ ...file, auxiliaryPath: this.request.newNames.get(file.fileNo) ?? convertedPath(file.path, pairs) }));
  }

  private get datafilePatterns(): readonly string[] {
    return this.request.fileNameConvert.length > 0 ? this.request.fileNameConvert : patternsOf(this.port.auxiliary.getSpfileParam('db_file_name_convert'));
  }

  private get tempfileRenamings(): FileRenaming[] {
    const pairs = this.datafilePatterns;
    return (this.port.target.getTempfiles?.() ?? []).map(({ path }) => ({ from: path, to: convertedPath(path, pairs) }));
  }

  private renamedFiles(files: readonly NamedDatafile[], description: MountedDatabaseDescription): FileRenaming[] {
    const members = description.redoGroups.flatMap((group) => group.members).map((member) => ({ from: member, to: this.auxiliaryMember(member) }));
    return [...files.map((file) => ({ from: file.path, to: file.auxiliaryPath })), ...this.tempfileRenamings, ...members].filter(({ from, to }) => from !== to);
  }

  private get redoGroups(): MountedDatabaseDescription['redoGroups'] {
    return (this.description ??= this.port.target.describeMountedDatabase?.() ?? null)?.redoGroups ?? [];
  }

  private auxiliaryMember(member: string): string {
    return convertedPath(member, patternsOf(this.port.auxiliary.getSpfileParam('log_file_name_convert')));
  }

  private refuseConflicts(files: readonly NamedDatafile[]): void {
    if (this.request.noFilenameCheck) return;
    const used = new Set(files.map((file) => file.path));
    const datafiles = [...files].sort((left, right) => right.fileNo - left.fileNo).map((file) => file.auxiliaryPath).filter((path) => used.has(path));
    const members = this.redoGroups.flatMap((group) => group.members);
    const redoLogs = members.map((member) => this.auxiliaryMember(member)).filter((path) => members.includes(path));
    const conflicts = [...datafiles, ...redoLogs];
    if (conflicts.length > 0) throw new DuplicationFailure(conflicts.map((path) => rmanMessage(RMAN_ERRORS.RMAN_05001, path)));
  }

  private newNameLines(files: readonly NamedDatafile[]): string[] {
    return files.flatMap((file) => [`   set newname for datafile  ${file.fileNo} to `, ` "${file.auxiliaryPath}";`]);
  }

  private tempfileLines(): string[] {
    const renamings = this.tempfileRenamings;
    return renamings.length === 0 ? [] : [...renamings.flatMap(({ to }, index) => [`   set newname for tempfile  ${index + 1} to `, ` "${to}";`]), '   switch clone tempfile all;'];
  }

  private sayTempfiles(): void {
    const renamings = this.tempfileRenamings;
    renamings.forEach(() => { this.port.say('executing command: SET NEWNAME'); this.port.say(''); });
    renamings.forEach(({ to }, index) => this.port.say(`renamed tempfile ${index + 1} to ${to} in control file`));
    if (renamings.length > 0) this.port.say('');
  }

  private restoreAndRecover(files: readonly NamedDatafile[]): { received: readonly ReceivedLog[] } {
    const { target } = this.port;
    const bounded = this.request.untilScn ?? this.lastArchivedScn();
    const standby = this.request.standby;
    const untilLine = !this.request.fromActive && (!standby || this.request.doRecover) ? [`   set until scn  ${bounded};`] : [];
    this.memoryScript(
      ...untilLine, ...(standby ? this.tempfileLines() : []), ...this.newNameLines(files),
      '   restore',
      ...(this.request.fromActive ? ['   from  nonsparse   from service ', ` '${this.serviceName}'   clone database`] : ['   clone database']),
      '   ;', ...(this.request.fromActive ? ["   sql 'alter system archive log current';"] : []));
    if (untilLine.length > 0) { this.port.say('executing command: SET until clause'); this.port.say(''); }
    if (standby) this.sayTempfiles();
    files.forEach(() => { this.port.say('executing command: SET NEWNAME'); this.port.say(''); });
    if (!this.request.fromActive) {
      this.restoring(() => this.restoreFromBackups(files, bounded));
      this.memoryScript('   switch clone datafile all;');
      this.switchDatafiles(files);
      return { received: standby && !this.request.doRecover ? [] : this.recover(files, bounded, this.logsFromBackups(files, bounded)) };
    }
    target.checkpointDatafiles?.();
    const startScn = target.getCheckpointScn?.() ?? target.getCurrentScn?.() ?? 0;
    this.restoring(() => this.restoreFromService(files));
    ['', 'sql statement: alter system archive log current'].forEach((line) => this.port.say(line));
    if (target.archiveCurrentLog?.() === true) this.port.say(RMAN_CURRENT_LOG_ARCHIVED);
    if (standby && !this.request.doRecover) {
      this.memoryScript('   switch clone datafile all;');
      this.switchDatafiles(files);
      return { received: [] };
    }
    this.memoryScript(`   restore clone force from service  '${this.serviceName}' `, `           archivelog from scn  ${startScn};`, '   switch clone datafile all;');
    const received = this.receiveArchivedLogs(startScn);
    this.port.say('');
    this.switchDatafiles(files);
    return { received: this.recover(files, this.lastArchivedScn(), received) };
  }

  private lastArchivedScn(): number {
    return Math.max(0, ...this.port.archivedLogs().map((log) => log.nextScn));
  }

  private restoreFromService(files: readonly NamedDatafile[]): void {
    const lanes: { name: string; busyMs: number; elapsedMs: number | null }[] = this.channelNames.map((name) => ({ name, busyMs: 0, elapsedMs: null }));
    const complete = (lane: (typeof lanes)[number]): void => {
      if (lane.elapsedMs !== null) this.port.say(`channel ${lane.name}: restore complete, elapsed time: ${formatElapsed(lane.elapsedMs)}`);
      lane.elapsedMs = null;
    };
    for (const file of files) {
      const lane = lanes.reduce((least, candidate) => (candidate.busyMs < least.busyMs ? candidate : least));
      complete(lane);
      this.port.say(`channel ${lane.name}: starting datafile backup set restore`);
      this.port.say(`channel ${lane.name}: using network backup set from service ${this.serviceName}`);
      this.port.say(`channel ${lane.name}: specifying datafile(s) to restore from backup set`);
      this.port.say(`channel ${lane.name}: restoring datafile ${paddedFile(file.fileNo)} to ${file.auxiliaryPath}`);
      this.sendDatafile(file, this.readTargetFile(file.path));
      lane.elapsedMs = simulateBackupElapsedMs(file.sizeBytes);
      lane.busyMs += lane.elapsedMs;
    }
    lanes.filter((lane) => lane.elapsedMs !== null).sort((left, right) => left.busyMs - right.busyMs).forEach(complete);
    this.port.auxiliary.spendHostTime?.(Math.max(...lanes.map((lane) => lane.busyMs)));
  }

  private sendDatafile(file: NamedDatafile, body: string): void {
    this.send({ kind: 'DATAFILE', fileNo: file.fileNo, path: file.auxiliaryPath, tablespace: file.tablespace, tablespaceType: 'PERMANENT', sizeBytes: file.sizeBytes, body });
  }

  private restoreFromBackups(files: readonly NamedDatafile[], untilScn: number): void {
    const usable = this.port.backupSets.filter((set) => set.type !== 'DATAFILECOPY' && set.type !== 'CONTROLFILECOPY' && set.type !== 'INCREMENTAL_1'
      && set.datafiles.length > 0 && set.datafiles.every((entry) => entry.ckpScn.value <= untilScn));
    const chosen = new Map<BackupSet, NamedDatafile[]>();
    const unsupplied: NamedDatafile[] = [];
    for (const file of files) {
      const set = newestSupplierOf(usable, file.fileNo);
      if (set === undefined) unsupplied.push(file); else chosen.set(set, [...(chosen.get(set) ?? []), file]);
    }
    if (unsupplied.length > 0) this.refuseUnsupplied(unsupplied);
    let channelIndex = 0;
    for (const [set, supplied] of chosen) {
      const channel = this.channelNames[channelIndex++ % this.channelNames.length];
      this.port.say(`channel ${channel}: starting datafile backup set restore`);
      this.port.say(`channel ${channel}: specifying datafile(s) to restore from backup set`);
      supplied.forEach((file) => this.port.say(`channel ${channel}: restoring datafile ${paddedFile(file.fileNo)} to ${file.auxiliaryPath}`));
      const bodies: Record<string, string> = {};
      const pieces = set.pieces.filter((piece) => piece.status === 'AVAILABLE');
      pieces.forEach((piece, index) => {
        this.port.say(`channel ${channel}: reading from backup piece ${piece.path}`);
        const text = this.readPiece(piece.path, channel);
        if (text === null) this.refuseUnsupplied(supplied);
        Object.assign(bodies, parseBackupPieceImage(text)?.datafiles ?? {});
        this.port.say(`channel ${channel}: piece handle=${piece.path} tag=${piece.tag.label}`);
        this.port.say(`channel ${channel}: restored backup piece ${index + 1}`);
      });
      for (const file of supplied) {
        const recordedPath = set.datafiles.find((entry) => entry.fileNo === file.fileNo)?.path ?? file.path;
        const body = bodies[recordedPath] ?? bodies[file.path];
        if (body === undefined) this.refuseUnsupplied([file]);
        this.sendDatafile(file, body);
      }
      const elapsedMs = simulateBackupElapsedMs(supplied.reduce((total, file) => total + file.sizeBytes, 0));
      this.port.auxiliary.spendHostTime?.(elapsedMs);
      this.port.say(`channel ${channel}: restore complete, elapsed time: ${formatElapsed(elapsedMs)}`);
    }
  }

  private refuseUnsupplied(files: readonly NamedDatafile[]): never {
    throw this.asScriptFailure([
      RMAN_ERRORS.RMAN_06026_ABORT,
      ...[...files].sort((left, right) => right.fileNo - left.fileNo).map((file) => rmanMessage(RMAN_ERRORS.RMAN_06023_DATAFILE, file.fileNo)),
    ]);
  }

  private receiveArchivedLogs(fromScn: number): ReceivedLog[] {
    const wanted = this.port.archivedLogs().filter((log) => log.nextScn > fromScn);
    const received: ReceivedLog[] = [];
    this.restoring(() => {
      wanted.forEach((log, index) => {
        const channel = this.channelNames[index % this.channelNames.length];
        this.port.say(`channel ${channel}: starting archived log restore to default destination`);
        this.port.say(`channel ${channel}: using network backup set from service ${this.serviceName}`);
        this.port.say(`channel ${channel}: restoring archived log`);
        this.port.say(`archived log thread=${log.thread} sequence=${log.sequence}`);
        received.push({ record: log, path: this.sendArchivedLog(log, this.readTargetFile(log.path)), shipped: true });
      });
      this.channelNames.slice(0, wanted.length).forEach((channel) => this.port.say(`channel ${channel}: restore complete, elapsed time: ${this.spend(1)}`));
    });
    return received;
  }

  private sendArchivedLog(log: ArchivedLogRecord, body: string): string {
    return this.send({
      kind: 'ARCHIVEDLOG', fileNo: 0, path: log.path, tablespace: '', tablespaceType: 'ARCHIVELOG', sizeBytes: body.length, body,
      log: { sequence: log.sequence, firstScn: log.firstScn, resetlogsId: this.port.resetlogsIdOf(log) },
    });
  }

  private logsFromBackups(files: readonly NamedDatafile[], untilScn: number): () => ReceivedLog[] {
    return () => {
      const startScn = Math.min(untilScn, ...files.flatMap((file) => {
        const checkpoint = datafileCheckpointScn(this.auxiliaryDatafile(file)) ?? untilScn;
        return file.readOnly === true && file.frozenCheckpointScn !== undefined && checkpoint >= file.frozenCheckpointScn ? [] : [checkpoint];
      }));
      const wanted = this.port.archivedLogs().filter((log) => log.nextScn > startScn && log.firstScn < untilScn);
      const absent = wanted.filter((log) => this.port.auxiliary.readServerFile?.(log.path).ok !== true);
      wanted.filter((log) => !absent.includes(log)).forEach((log) => this.sayOnDisk(log, log.path));
      const restored = this.restoreLogsFromBackups(absent);
      const lost = absent.filter((log) => !restored.has(log));
      if (lost.length > 0) {
        throw this.asScriptFailure([RMAN_ERRORS.RMAN_06053, ...lost.reverse().map((log) => rmanMessage(RMAN_ERRORS.RMAN_06025, log.thread, log.sequence, log.firstScn))]);
      }
      return wanted.map((record) => ({ record, path: restored.get(record) ?? record.path, shipped: restored.has(record) }));
    };
  }

  private restoreLogsFromBackups(logs: readonly ArchivedLogRecord[]): Map<ArchivedLogRecord, string> {
    const suppliers = new Map<string, { readonly tag: string; readonly bodies: Map<ArchivedLogRecord, string> }>();
    for (const log of logs) {
      const holders = this.port.backupSets.filter((set) => (set.archivedLogs ?? []).some((entry) => entry.sequence === log.sequence && entry.lowScn === log.firstScn));
      for (const piece of holders.flatMap((set) => set.pieces).filter((candidate) => candidate.status === 'AVAILABLE').reverse()) {
        const read = this.port.auxiliary.readServerFile?.(piece.path);
        const body = read?.ok === true ? parseBackupPieceImage(read.value)?.archivedLogs?.[log.path] : undefined;
        if (body === undefined) continue;
        const supplier = suppliers.get(piece.path) ?? { tag: piece.tag.label, bodies: new Map() };
        suppliers.set(piece.path, supplier);
        supplier.bodies.set(log, body);
        break;
      }
    }
    const restored = new Map<ArchivedLogRecord, string>();
    [...suppliers].forEach(([path, { tag, bodies }], index) => {
      const channel = this.channelNames[index % this.channelNames.length];
      this.port.say(`channel ${channel}: starting archived log restore to default destination`);
      for (const log of bodies.keys()) {
        this.port.say(`channel ${channel}: restoring archived log`);
        this.port.say(`archived log thread=${log.thread} sequence=${log.sequence}`);
      }
      this.port.say(`channel ${channel}: reading from backup piece ${path}`);
      for (const [log, body] of bodies) restored.set(log, this.sendArchivedLog(log, body));
      this.port.say(`channel ${channel}: piece handle=${path} tag=${tag}`);
      this.port.say(`channel ${channel}: restored backup piece 1`);
      this.port.say(`channel ${channel}: restore complete, elapsed time: ${this.spend(1)}`);
    });
    return restored;
  }

  private sayOnDisk(log: ArchivedLogRecord, path: string): void {
    this.port.say(`archived log for thread ${log.thread} with sequence ${log.sequence} is already on disk as file ${path}`);
  }

  private auxiliaryDatafile(file: NamedDatafile): string | null {
    const read = this.port.auxiliary.readServerFile?.(file.auxiliaryPath);
    return read?.ok === true ? imageCopyBody(read.value) : null;
  }

  private recover(files: readonly NamedDatafile[], untilScn: number, logs: readonly ReceivedLog[] | (() => ReceivedLog[])): readonly ReceivedLog[] {
    this.memoryScript(`   set until scn  ${untilScn};`, '   recover', ...(this.request.standby ? ['   standby'] : []), '   clone database', '    delete archivelog', '   ;');
    ['executing command: SET until clause', '', `Starting recover at ${this.today()}`].forEach((line) => this.port.say(line));
    this.openChannels();
    ['', 'starting media recovery', ''].forEach((line) => this.port.say(line));
    if (typeof logs !== 'function') logs.forEach((log) => this.sayOnDisk(log.record, log.path));
    const received = typeof logs === 'function' ? logs() : logs;
    received.forEach(({ record, path }) => this.port.say(`archived log file name=${path} thread=${record.thread} sequence=${record.sequence}`));
    this.applyRedo(files, untilScn, received);
    if (!this.request.fromActive) this.dropRestoredLogs(received);
    this.port.say(`media recovery complete, elapsed time: ${this.spend(1)}`);
    this.port.say(`Finished recover at ${this.today()}`);
    return received;
  }

  private applyRedo(files: readonly NamedDatafile[], untilScn: number, received: readonly ReceivedLog[]): void {
    const sources: RedoSource[] = received.flatMap(({ record, path }) => {
      const read = this.port.auxiliary.readServerFile?.(path);
      if (read?.ok !== true) return [];
      return [{ sequence: record.sequence, firstScn: record.firstScn, nextScn: record.nextScn, image: parseBackupPieceImage(read.value), records: parseRedoStream(read.value) }];
    });
    for (const file of files) {
      const current = this.auxiliaryDatafile(file);
      const recovered = current === null ? null : rollForward(current, file.path, datafileCheckpointScn(current) ?? 0, sources, untilScn);
      if (recovered !== null && recovered !== current) this.sendDatafile(file, recovered);
    }
  }

  private dropRestoredLogs(received: readonly ReceivedLog[]): void {
    received.filter((log) => log.shipped).forEach((log, index) => {
      this.port.say('channel clone_default: deleting archived log(s)');
      this.port.say(`archived log file name=${log.path} RECID=${index + 1} STAMP=${this.stamp()}`);
      this.port.auxiliary.removeServerFile?.(log.path);
    });
  }

  private stamp(): number { return oracleStamp(this.port.auxiliary, rmanNowMs(this.port.auxiliary)); }

  private switchDatafiles(files: readonly NamedDatafile[], firstRecid?: number): void {
    const stamp = this.stamp();
    files.forEach((file, index) => {
      this.port.say(`datafile ${file.fileNo} switched to datafile copy`);
      this.port.say(`input datafile copy RECID=${firstRecid === undefined ? this.copyRecid++ : firstRecid + index} STAMP=${stamp} file name=${file.auxiliaryPath}`);
    });
  }

  private deleteReceivedLogs(received: readonly ReceivedLog[]): void {
    this.memoryScript('   delete clone force archivelog all;');
    const targetChannels = this.channelNames.map((name) => name.replace('_AUX', ''));
    if (this.targetChannelsOpen) targetChannels.forEach((name) => this.port.say(`released channel: ${name}`));
    this.channelNames.forEach((name) => this.port.say(`released channel: ${name}`));
    this.auxiliaryChannels.releaseAutomatic();
    this.channelsOpen = false;
    this.announceChannels(targetChannels);
    received.forEach((log, index) => {
      this.port.auxiliary.removeServerFile?.(log.path);
      this.port.say('deleted archived log');
      this.port.say(`archived log file name=${log.path} RECID=${index + 1} STAMP=${this.stamp()}`);
    });
    [`Deleted ${received.length} objects`, ''].forEach((line) => this.port.say(line));
  }

  private sendPasswordFile(): void {
    const path = this.passwordFileOf(this.port.auxiliary);
    this.memoryScript('   backup as copy reuse', `   passwordfile auxiliary format  '${path}'   ;`);
    this.port.say(`Starting backup at ${this.today()}`);
    this.targetChannelsOpen = true;
    this.announceChannels(this.channelNames.map((name) => name.replace('_AUX', '')));
    const body = this.readTargetFile(this.passwordFileOf(this.port.target));
    this.send({ kind: 'PASSWORDFILE', fileNo: 0, path, tablespace: '', tablespaceType: 'PASSWORDFILE', sizeBytes: body.length, body });
    this.port.say(`Finished backup at ${this.today()}`);
  }

  private passwordFileOf(context: IRmanOracleContext): string {
    const answer = context.querySqlStatement?.('SELECT instance_name FROM V$INSTANCE');
    const sid = answer?.ok === true ? String(answer.rows[0]?.[0] ?? context.dbName) : context.dbName;
    return passwordFilePath(sid);
  }

  private resetLines(): string[] {
    return [...this.setParameterLines('db_name', this.originalName, 'Reset to original value by RMAN'), '   sql clone "alter system reset  db_unique_name scope=spfile";'];
  }

  private resetParameters(): void {
    this.setParameter('db_name', this.originalName, 'Reset to original value by RMAN');
    this.port.say('');
    this.runOnAuxiliary('alter system reset db_unique_name scope=spfile');
    this.port.say('sql statement: alter system reset  db_unique_name scope=spfile');
    this.parametersChanged = false;
  }

  private restoreAuxiliaryParameters(): void {
    if (!this.parametersChanged || this.spfileCreated) return;
    try {
      this.startAuxiliary(true);
      this.memoryScript(...this.resetLines(), '   shutdown clone immediate;');
      this.resetParameters();
      this.shutAuxiliaryDown();
    } catch (failure) {
      if (!(failure instanceof DuplicationFailure)) throw failure;
    }
  }

  private takeOwnIdentity(files: readonly NamedDatafile[]): void {
    this.startAuxiliary(true);
    this.memoryScript(...this.resetLines());
    this.resetParameters();
    this.startAuxiliary(true);
    const [system, ...others] = files;
    this.createControlFile(system);
    this.memoryScript(...this.tempfileLines(), ...this.catalogLines(others), '   switch clone datafile all;');
    this.sayTempfiles();
    const stamp = this.stamp();
    others.forEach((file, index) => {
      this.port.say('cataloged datafile copy');
      this.port.say(`datafile copy file name=${file.auxiliaryPath} RECID=${index + 1} STAMP=${stamp}`);
    });
    this.port.say('');
    others.forEach((file) => this.runOnAuxiliary(`ALTER DATABASE RENAME FILE '${missingDatafilePath(file.fileNo)}' TO '${sqlText(file.auxiliaryPath)}'`));
    this.switchDatafiles(others, 1);
  }

  private catalogLines(files: readonly NamedDatafile[]): string[] {
    return files.map((file, index) => `${index === 0 ? '   catalog clone datafilecopy  ' : ' '}"${file.auxiliaryPath}"${index === files.length - 1 ? ';' : ', '}`);
  }

  private createControlFile(system: NamedDatafile): void {
    const clauses = this.redoGroups.map(({ group, members, sizeBytes }) =>
      `  GROUP     ${group} ( ${members.map((member) => `'${sqlText(this.auxiliaryMember(member))}'`).join(', ')} ) SIZE ${Math.round(sizeBytes / MEGABYTE)} M  REUSE`);
    const statement = [
      `CREATE CONTROLFILE REUSE SET DATABASE "${this.originalName}" RESETLOGS ${this.port.target.isArchiveLogMode?.() === false ? 'NOARCHIVELOG' : 'ARCHIVELOG'} `,
      ...CONTROL_FILE_LIMITS, ' LOGFILE', clauses.join(',\n'), ' DATAFILE', `  '${sqlText(system.auxiliaryPath)}'`, ' CHARACTER SET AL32UTF8',
    ].join('\n');
    this.runOnAuxiliary(statement);
    [`sql statement: ${statement}`, ''].forEach((line) => line.split('\n').forEach((part) => this.port.say(part)));
  }

  private openAuxiliary(): void {
    this.memoryScript('   Alter clone database open resetlogs;');
    this.runOnAuxiliary('ALTER DATABASE OPEN RESETLOGS');
    this.tempfileRenamings.forEach(({ from, to }) => this.restoreTempfile(from, to));
    this.port.say('database opened');
  }

  private restoreTempfile(from: string, to: string): void {
    const tempfile = this.port.target.getTempfiles?.().find((candidate) => candidate.path === from);
    if (tempfile === undefined) return;
    this.runOnAuxiliary(`ALTER TABLESPACE ${tempfile.tablespace} ADD TEMPFILE '${sqlText(to)}' SIZE ${Math.round(tempfile.sizeBytes / MEGABYTE)}M REUSE${tempfile.autoextend ? ' AUTOEXTEND ON' : ''}`);
  }
}
