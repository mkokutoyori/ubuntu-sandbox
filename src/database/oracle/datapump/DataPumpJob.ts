import { nameArgument, writtenName } from '../naming/QuotedNames';
import type { OracleDatabase } from '../OracleDatabase';
import { EXTENT_BLOCKS, SpaceQuota } from '../storage/SpaceQuota';
import { ORACLE_ERRORS, missingFileOsLines, oracleError, osAdditionalInformation, osErrorLines } from '../OracleConfig';
import { likeRegExp } from '../functions/likePattern';
import { locatePartition } from '../partitioning/PartitionRouter';
import type { TableMeta } from '../../engine/storage/BaseStorage';
import { hostBannerTime } from '../time/OracleHostClock';
import {
  DataPumpEngine, admittedBy, decodeCell, inTransferOrder, isSelectedPartition, partitioningOf, tableDataObjects,
  type DataPumpDump, type DumpTableEntry, type TableDataObject, type TableExistsAction, type TransferFilters,
} from './DataPumpEngine';
import { DEFAULT_DUMP_ALGORITHM, leavesEncryptedRowsClear, openDump, sealDump, type DumpEncryption, type EncryptionMode, type EncryptionScope } from './DumpSealing';
import { schemaInstantiation } from './DataPumpImport';
import { parseObjectFilters, parseTableQuery, splitOutsideQuotes } from './DataPumpFilters';
import { isAffirmative, type DataPumpTool } from './DataPumpParameters';
import { EXPORT_ORDER, isSupportedPath, qualifiedPath, type DataPumpMode, type ObjectPath } from './objectPaths';

export interface DataPumpRequest {
  readonly tool: DataPumpTool;
  readonly parameters: readonly (readonly [string, string])[];
  readonly commandLine: string;
  readonly banner: readonly string[];
}

export interface DataPumpOutcome {
  readonly lines: readonly string[];
  readonly exitCode: number;
}

const DUMP_FILE_MODE = 0o660;
const TEXT_FILE_MODE = 0o666;
const EXIT_SUCCESS = 0;
const EXIT_FATAL = 1;
const EXIT_WITH_ERRORS = 5;
const SUCCESS_RULE = '*'.repeat(78);
const DEFAULT_DIRECTORY = 'DATA_PUMP_DIR';
const FULL_ROLES: Readonly<Record<DataPumpTool, readonly string[]>> = {
  expdp: ['DBA', 'EXP_FULL_DATABASE', 'DATAPUMP_EXP_FULL_DATABASE'],
  impdp: ['DBA', 'IMP_FULL_DATABASE', 'DATAPUMP_IMP_FULL_DATABASE'],
};
const SQL_FILE_EVENTS = ['10150 TRACE NAME CONTEXT FOREVER, LEVEL 1', '10904 TRACE NAME CONTEXT FOREVER, LEVEL 1', '25475 TRACE NAME CONTEXT FOREVER, LEVEL 1', '10407 TRACE NAME CONTEXT FOREVER, LEVEL 1', '10851 TRACE NAME CONTEXT FOREVER, LEVEL 1', '22830 TRACE NAME CONTEXT FOREVER, LEVEL 192 '];
const PLSQL_PATHS = /^(?:PACKAGE\/PACKAGE_|FUNCTION\/FUNCTION|PROCEDURE\/PROCEDURE|TABLE\/TRIGGER|VIEW\/TRIGGER|TYPE\/)/;

const SCHEMA_TABLE_PATHS: readonly ObjectPath[] = [
  'TABLE/TABLE_DATA', 'TABLE/TABLE', 'TABLE/STATISTICS/TABLE_STATISTICS',
];

export class DataPumpFailure extends Error {
  constructor(readonly lines: readonly string[]) { super(lines.join('\n')); }
}

const MASTER_TABLE_NAME_ATTEMPTS = '05';
const refuse = (...lines: string[]): never => { throw new DataPumpFailure(lines); };

export function sizeText(bytes: number): string {
  const [value, unit] = bytes >= 1024 ** 3 ? [bytes / 1024 ** 3, 'GB'] : bytes >= 1024 ** 2 ? [bytes / 1024 ** 2, 'MB'] : [bytes / 1024, 'KB'];
  return `${Number.isInteger(value) ? value : value.toPrecision(4)} ${unit}`;
}

function dataObjectName(object: TableDataObject): string {
  return `"${object.schema}"."${object.table}"${object.partition === null ? '' : `:"${object.partition}"`}`;
}

function aligned(prefix: string, name: string, size: string): string {
  return `${prefix}${name}${' '.repeat(Math.max(1, 65 - prefix.length - name.length - size.length))}${size}`;
}

function transferLine(action: 'exported' | 'imported', object: TableDataObject): string {
  return `${aligned(`. . ${action} `, dataObjectName(object), sizeText(object.bytes))}${String(object.rows).padStart(8)} rows`;
}

function listOf(value: string | undefined): string[] | undefined {
  return value === undefined ? undefined : splitOutsideQuotes(value.trim().replace(/^\((.*)\)$/s, '$1'));
}

export function runDataPumpJob(db: OracleDatabase, user: string, request: DataPumpRequest): DataPumpOutcome {
  return new DataPumpJob(db, user.toUpperCase(), request).run();
}

interface TableSelection {
  readonly schema: string;
  readonly pattern: string;
  readonly partition: string | null;
}

class DataPumpJob {
  private readonly parameters: ReadonlyMap<string, string>;
  private readonly lines: string[] = [];
  private readonly startedMs: number;
  private readonly privileged: boolean;
  private logPath: string | null = null;
  private errors = 0;

  constructor(private readonly db: OracleDatabase, private readonly user: string, private readonly request: DataPumpRequest) {
    this.parameters = new Map(request.parameters);
    this.startedMs = db.instance.hostClock().nowMs();
    const roles = db.catalog.getSecurityEngine()?.privileges.getGrantedRoles(user) ?? [];
    this.privileged = user === 'SYS' || FULL_ROLES[request.tool].some(role => roles.includes(role));
  }

  run(): DataPumpOutcome {
    let exitCode: number;
    try {
      exitCode = this.request.tool === 'expdp' ? this.export() : this.import();
    } catch (failure) {
      if (!(failure instanceof DataPumpFailure)) throw failure;
      this.lines.push(...failure.lines, '');
      exitCode = EXIT_FATAL;
    }
    if (this.logPath !== null) this.db.instance.writeDeviceFile(this.logPath, `${[';;; ', ...this.request.banner.slice(0, -1), ';;; ', this.connectedLine(), ...this.loggedLines()].map(writtenName).join('\n')}\n`, TEXT_FILE_MODE);
    return { lines: this.lines.map(writtenName), exitCode };
  }

  private loggedLines(): string[] {
    const written = this.lines.filter(line => line !== ORACLE_ERRORS.ORA_39001);
    while (written[written.length - 1] === '') written.pop();
    return written;
  }

  private connectedLine(): string {
    return `Connected to: ${this.db.instance.getVersionBanner()[0]}`;
  }

  private value(keyword: string): string | undefined {
    return this.parameters.get(keyword);
  }

  private flag(keyword: string): boolean {
    return isAffirmative(this.value(keyword));
  }

  private mode(): DataPumpMode {
    return this.flag('FULL') ? 'FULL' : this.value('TABLES') !== undefined ? 'TABLE' : this.value('SCHEMAS') !== undefined || this.request.tool === 'expdp' ? 'SCHEMA' : 'FULL';
  }

  private filters(mode: DataPumpMode): TransferFilters {
    const parsed = ['INCLUDE', 'EXCLUDE'].map(keyword => {
      const filters = parseObjectFilters(this.value(keyword));
      if (filters.ok === false) return refuse(ORACLE_ERRORS.ORA_39001, oracleError(ORACLE_ERRORS.ORA_39071, keyword), '');
      const unknown = filters.filters.find(filter => !isSupportedPath(mode, filter.path));
      if (unknown !== undefined) refuse(ORACLE_ERRORS.ORA_39001, oracleError(ORACLE_ERRORS.ORA_39038, unknown.path, mode));
      return filters.filters;
    });
    const content = (this.value('CONTENT') ?? 'ALL').toUpperCase() as NonNullable<TransferFilters['content']>;
    return { content, include: parsed[0], exclude: parsed[1], query: parseTableQuery(this.value('QUERY')) };
  }

  private directoryPath(name: string, access: 'READ' | 'WRITE', prefix: readonly string[]): string {
    const directory = this.db.catalog.getDirectory(name);
    if (!directory || !this.db.seesDirectory(this.user, name)) return refuse(...prefix, oracleError(ORACLE_ERRORS.ORA_39087, name), '');
    if (!this.db.canAccessDirectory(this.user, name, access)) return refuse(...prefix, ORACLE_ERRORS.ORA_31631, '');
    return directory.path.replace(/\/+$/, '');
  }

  private filePath(spec: string, access: 'READ' | 'WRITE', prefix: readonly string[]): string {
    const qualified = /^([^:/]+):(.+)$/.exec(spec.trim());
    const directory = qualified?.[1] ?? this.value('DIRECTORY') ?? (this.privileged ? DEFAULT_DIRECTORY : undefined);
    if (directory === undefined) return refuse(...prefix, ORACLE_ERRORS.ORA_39145, '');
    return `${this.directoryPath(nameArgument(directory), access, prefix)}/${qualified?.[2] ?? spec.trim()}`;
  }

  private openLog(defaultName: string): void {
    if (this.flag('NOLOGFILE')) return;
    const prefix = [ORACLE_ERRORS.ORA_39002, ORACLE_ERRORS.ORA_39070];
    const path = this.filePath(this.value('LOGFILE') ?? defaultName, 'WRITE', prefix);
    const refusal = this.db.instance.createDeviceFile(path, '', TEXT_FILE_MODE);
    if (refusal !== null) refuse(...prefix, refusal === 'ENOENT' ? ORACLE_ERRORS.ORA_29283 : ORACLE_ERRORS.ORA_29283_CANNOT_OPEN, '');
    this.logPath = path;
  }

  private jobName(prefix: string): string {
    const given = this.value('JOB_NAME');
    if (given === undefined) return `${prefix}_01`;
    return /^(['"]).*\1$/.test(given) ? given.slice(1, -1) : given.toUpperCase();
  }

  private requireMasterTable(prefix: string): void {
    const tablespace = this.db.catalog.getUser(this.user)?.defaultTablespace ?? 'USERS';
    const mayCreate = this.user === 'SYS' || (this.db.catalog.getSecurityEngine()?.privileges.hasSystemPrivilege(this.user, 'CREATE TABLE') ?? true);
    const refusal = mayCreate ? new SpaceQuota(this.db.storage, this.db.catalog).refusalOf(this.user, tablespace, EXTENT_BLOCKS) : { template: ORACLE_ERRORS.ORA_01031, tablespace };
    if (refusal === null) return;
    const name = this.value('JOB_NAME') === undefined ? `${prefix}_${MASTER_TABLE_NAME_ATTEMPTS}` : this.jobName(prefix);
    const raisedAt = (unit: string, line: number): string => oracleError(ORACLE_ERRORS.ORA_06512, unit, String(line));
    refuse(
      ORACLE_ERRORS.ORA_31626, oracleError(ORACLE_ERRORS.ORA_31633, `${this.user}.${name}`), raisedAt('SYS.DBMS_SYS_ERROR', 95), raisedAt('SYS.KUPV$FT', 1163),
      oracleError(refusal.template, refusal.tablespace), raisedAt('SYS.KUPV$FT', 1056), raisedAt('SYS.KUPV$FT', 1044), '',
    );
  }

  private startingLine(job: string): string {
    return `Starting "${this.user}"."${job}":  ${this.request.commandLine} `;
  }

  private complete(job: string, exitCode?: number): number {
    const clock = this.db.instance.hostClock();
    const seconds = Math.max(0, Math.floor((clock.nowMs() - this.startedMs) / 1000));
    const pad = (value: number): string => String(value).padStart(2, '0');
    const elapsed = `${Math.floor(seconds / 86400)} ${pad(Math.floor(seconds / 3600) % 24)}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`;
    const verdict = this.errors === 0 ? 'successfully completed' : `completed with ${this.errors} error(s)`;
    this.lines.push(`Job "${this.user}"."${job}" ${verdict} at ${hostBannerTime(clock)} elapsed ${elapsed}`, '');
    return exitCode ?? (this.errors === 0 ? EXIT_SUCCESS : EXIT_WITH_ERRORS);
  }

  private tableSelections(): TableSelection[] | undefined {
    return listOf(this.value('TABLES'))?.map(spec => {
      const match = /^(?:("[^"]+"|[^".:]+)\.)?("[^"]+"|[^".:]+)(?::(.+))?$/.exec(spec);
      if (match === null) return { schema: this.user, pattern: nameArgument(spec), partition: null };
      return { schema: match[1] === undefined ? this.user : nameArgument(match[1]), pattern: nameArgument(match[2]), partition: match[3] === undefined ? null : nameArgument(match[3]) };
    });
  }

  private export(): number {
    const mode = this.mode();
    const estimateOnly = this.flag('ESTIMATE_ONLY');
    const selections = this.tableSelections();
    const schemas = mode === 'SCHEMA' ? (listOf(this.value('SCHEMAS')) ?? [this.user]).map(nameArgument) : [...new Set((selections ?? []).map(selection => selection.schema))];
    if (mode === 'FULL' && !this.privileged) refuse(ORACLE_ERRORS.ORA_31631, ORACLE_ERRORS.ORA_39161);
    if (!this.privileged && schemas.some(schema => schema !== this.user)) refuse(ORACLE_ERRORS.ORA_31631, ORACLE_ERRORS.ORA_39109);
    if (estimateOnly && this.value('DUMPFILE') !== undefined) refuse(ORACLE_ERRORS.ORA_39002, ORACLE_ERRORS.ORA_39201);
    this.requireMasterTable(`SYS_EXPORT_${mode}`);
    this.openLog('export.log');
    const unknownSchema = mode === 'SCHEMA' ? schemas.find(schema => !this.db.catalog.userExists(schema)) : undefined;
    if (unknownSchema !== undefined) refuse(ORACLE_ERRORS.ORA_39001, oracleError(ORACLE_ERRORS.ORA_39170, unknownSchema));
    const filters = this.filters(mode);
    const encryption = this.encryption();
    const dumpPaths = estimateOnly ? [] : this.createDumpFiles();

    const job = this.jobName(`SYS_EXPORT_${mode}`);
    this.lines.push(this.startingLine(job));
    this.audit('EXPORT', `JOB_TYPE=${mode};DUMPER DIRECTORY=${nameArgument(this.value('DIRECTORY') ?? DEFAULT_DIRECTORY)}`, filters.content === 'METADATA_ONLY');
    const dump = this.unload(mode, schemas, selections, filters);
    const paths = exportedPaths(dump, mode, filters, this.privileged);
    if (estimateOnly) return this.estimate(job, mode, dump, paths);

    this.lines.push(...paths.map(path => `Processing object type ${qualifiedPath(mode, path)}`));
    const data = inTransferOrder(dump.tables.filter(entry => entry.definition?.paths.includes('TABLE/TABLE_DATA'))).flatMap(entry => tableDataObjects(entry).filter(part => isSelectedPartition(entry, part.partition)));
    const unread = new Map(dump.tables.flatMap(entry => { const lines = this.undecipherable(entry); return lines === null ? [] : [[`${entry.schema}.${entry.name}`, lines] as const]; }));
    for (const object of data) {
      const lines = unread.get(`${object.schema}.${object.table}`);
      if (lines !== undefined) this.errors++;
      this.lines.push(...(lines === undefined ? [transferLine('exported', object)] : [oracleError(ORACLE_ERRORS.ORA_31693, dataObjectName(object)), ...lines, '']));
    }
    for (const entry of dump.tables) if (unread.has(`${entry.schema}.${entry.name}`)) entry.rows = [];
    if (leavesEncryptedRowsClear(encryption.scope) && data.some(({ schema, table }) => this.db.storage.encryptsRowsOf(schema, table))) this.lines.push(ORACLE_ERRORS.ORA_39173);
    this.reportMissingTables(dump, selections);
    if (paths.length === 0) {
      this.errors++;
      this.lines.push(ORACLE_ERRORS.ORA_31655);
      for (const path of dumpPaths) this.db.instance.removeDeviceFile(path);
      return this.complete(job);
    }
    DataPumpEngine.split(dump, dumpPaths.length).forEach((part, index) => this.db.instance.writeDeviceFile(dumpPaths[index], JSON.stringify(sealDump(part, encryption, this.db.instance.keystore)), DUMP_FILE_MODE));
    this.lines.push(`Master table "${this.user}"."${job}" successfully loaded/unloaded`, SUCCESS_RULE, `Dump file set for ${this.user}.${job} is:`, ...dumpPaths.map(path => `  ${path}`));
    return this.complete(job);
  }

  private undecipherable(entry: DumpTableEntry): string[] | null {
    const { storage, instance: { keystore } } = this.db;
    const tablespaceKey = storage.tablespaceKeyOf(entry.schema, entry.name);
    if (tablespaceKey !== undefined && keystore.masterKey(tablespaceKey.masterKeyId) === null) return [ORACLE_ERRORS.ORA_02354, this.closedKeystoreError()];
    const columnKey = storage.getTableMeta(entry.schema, entry.name)?.encryptionKey;
    return columnKey !== undefined && keystore.masterKey(columnKey.masterKeyId) === null ? [ORACLE_ERRORS.ORA_29913_POPULATE, this.closedKeystoreError()] : null;
  }

  private closedKeystoreError(): string {
    return this.db.instance.keystore.isOpen() ? ORACLE_ERRORS.ORA_28374 : ORACLE_ERRORS.ORA_28365;
  }

  private encryption(): DumpEncryption {
    const password = this.encryptionPassword();
    const written = this.value('ENCRYPTION')?.toUpperCase() as EncryptionScope | undefined;
    const mode = this.value('ENCRYPTION_MODE')?.toUpperCase() as EncryptionMode | undefined;
    const incompatible = (first: string, second: string): never => refuse(ORACLE_ERRORS.ORA_39002, oracleError(ORACLE_ERRORS.ORA_39050, first, second), '');
    if (password !== null && written === 'NONE') incompatible('ENCRYPTION', 'ENCRYPTION_PASSWORD');
    if (password === null && (written ?? 'NONE') === 'NONE') {
      for (const keyword of ['ENCRYPTION_MODE', 'ENCRYPTION_ALGORITHM']) if (this.value(keyword) !== undefined) incompatible('ENCRYPTION', keyword);
    }
    if (password !== null && mode === 'TRANSPARENT') incompatible('ENCRYPTION_MODE', 'ENCRYPTION_PASSWORD');
    const scope = written ?? (password === null ? 'NONE' : 'ALL');
    if (password === null && (mode === 'DUAL' || mode === 'PASSWORD' || scope === 'ENCRYPTED_COLUMNS_ONLY')) refuse(ORACLE_ERRORS.ORA_39002, ORACLE_ERRORS.ORA_39174, '');
    const { keystore } = this.db.instance;
    const masterKeyId = scope === 'NONE' || mode === 'PASSWORD' ? null : keystore.activeKeyId();
    if (scope !== 'NONE' && masterKeyId === null && (password === null || mode === 'DUAL')) {
      refuse(ORACLE_ERRORS.ORA_39002, ORACLE_ERRORS.ORA_39188, keystore.isOpen() ? ORACLE_ERRORS.ORA_28361 : ORACLE_ERRORS.ORA_28365, '');
    }
    return { scope, algorithm: (this.value('ENCRYPTION_ALGORITHM') ?? DEFAULT_DUMP_ALGORITHM).toUpperCase(), password, masterKeyId };
  }

  private encryptionPassword(): string | null {
    const password = this.value('ENCRYPTION_PASSWORD');
    if (password === undefined && this.flag('ENCRYPTION_PWD_PROMPT')) refuse(ORACLE_ERRORS.ORA_39002, ORACLE_ERRORS.ORA_39174, '');
    return password?.replace(/^"(.*)"$/s, '$1') ?? null;
  }

  private deciphered(dump: DataPumpDump): DataPumpDump {
    const opened = openDump(dump, this.encryptionPassword(), this.db.instance.keystore);
    if (opened.ok === true) return opened.dump;
    if (opened.reason === 'NO_MASTER_KEY') return refuse(ORACLE_ERRORS.ORA_39002, ORACLE_ERRORS.ORA_39189, this.closedKeystoreError(), '');
    return refuse(ORACLE_ERRORS.ORA_39002, opened.reason === 'PASSWORD_WRONG' ? ORACLE_ERRORS.ORA_39176 : ORACLE_ERRORS.ORA_39174, '');
  }

  private audit(action: string, textParameters: string, metadataOnly: boolean): void {
    this.db.catalog.recordComponentAction(this.user, 'Datapump', action, { dpTextParameters: textParameters, dpBooleanParameters: `METADATA_ONLY=${metadataOnly ? 'Y' : 'N'}` });
  }

  private createDumpFiles(): string[] {
    const prefix = [ORACLE_ERRORS.ORA_39001, ORACLE_ERRORS.ORA_39000];
    const copies = Math.max(1, Number(this.value('PARALLEL') ?? '1'));
    const names = (listOf(this.value('DUMPFILE')) ?? ['expdat.dmp']).flatMap(name => (
      /%U/i.test(name) ? Array.from({ length: copies }, (_, index) => name.replace(/%U/i, String(index + 1).padStart(2, '0'))) : [name]));
    const paths = names.map(name => this.filePath(name, 'WRITE', prefix));
    for (const path of paths) {
      if (this.db.instance.readDeviceFile(path) !== null && !this.flag('REUSE_DUMPFILES')) {
        refuse(...prefix, oracleError(ORACLE_ERRORS.ORA_31641, path), ORACLE_ERRORS.ORA_27038, osAdditionalInformation(1), '');
      }
    }
    for (const path of paths) {
      const refusal = this.db.instance.createDeviceFile(path, '', DUMP_FILE_MODE);
      if (refusal !== null) refuse(...prefix, oracleError(ORACLE_ERRORS.ORA_31641, path), ORACLE_ERRORS.ORA_27040, ...osErrorLines(refusal, 1), '');
    }
    return paths;
  }

  private unload(mode: DataPumpMode, schemas: string[], selections: TableSelection[] | undefined, filters: TransferFilters): DataPumpDump {
    const tables = mode === 'TABLE' ? (selections ?? []).flatMap(selection => this.tablesOf(selection).map(name => `${selection.schema}.${name}`)) : undefined;
    const { dump } = new DataPumpEngine(this.db).export({ ...filters, schemas, tables, full: mode === 'FULL', definitions: true, users: this.privileged });
    for (const entry of dump.tables) {
      const wanted = (selections ?? []).filter(selection => selection.schema === entry.schema && this.tablesOf(selection).includes(entry.name)).map(selection => selection.partition);
      if (wanted.length > 0 && !wanted.includes(null)) keepPartitions(entry, new Set(wanted as string[]));
    }
    return dump;
  }

  private tablesOf(selection: TableSelection): string[] {
    const pattern = likeRegExp(selection.pattern, null, '');
    return this.db.storage.getTableNames(selection.schema).filter(name => {
      if (name !== selection.pattern && !(selection.pattern.includes('%') && pattern.test(name))) return false;
      return selection.partition === null || this.db.storage.getTableMeta(selection.schema, name)?.partitioning?.partitions.some(partition => partition.name === selection.partition) === true;
    });
  }

  private reportMissingTables(dump: DataPumpDump, selections: TableSelection[] | undefined): void {
    for (const selection of selections ?? []) {
      if (this.tablesOf(selection).some(name => dump.tables.some(entry => entry.schema === selection.schema && entry.name === name))) continue;
      this.errors++;
      this.lines.push(oracleError(ORACLE_ERRORS.ORA_39166, `${selection.schema}.${selection.pattern}`));
    }
  }

  private estimate(job: string, mode: DataPumpMode, dump: DataPumpDump, paths: readonly ObjectPath[]): number {
    this.lines.push('Estimate in progress using BLOCKS method...');
    if (paths.includes('TABLE/TABLE_DATA')) this.lines.push(`Processing object type ${qualifiedPath(mode, 'TABLE/TABLE_DATA')}`);
    const engine = new DataPumpEngine(this.db);
    const objects = dump.tables.flatMap(tableDataObjects).map(object => ({ ...object, bytes: engine.segmentBytesOf(object.schema, object.table, object.partition) })).sort((a, b) => b.bytes - a.bytes);
    this.lines.push(...objects.map(object => aligned('.  estimated ', dataObjectName(object), sizeText(object.bytes))));
    this.lines.push(`Total estimation using BLOCKS method: ${sizeText(objects.reduce((sum, object) => sum + object.bytes, 0))}`);
    return this.complete(job);
  }

  private import(): number {
    const mode = this.mode();
    const remap = this.schemaRemap();
    if (!this.privileged && remap !== undefined && remap.to !== this.user) refuse(ORACLE_ERRORS.ORA_31631, oracleError(ORACLE_ERRORS.ORA_39122, 'REMAP_SCHEMA'));
    this.requireMasterTable(`SYS_${this.value('SQLFILE') === undefined ? 'IMPORT' : 'SQL_FILE'}_${mode}`);
    this.openLog('import.log');
    const dump = this.readDumpFiles();
    const filters = this.filters('FULL');
    const chosen = this.selectFromDump(dump, mode);
    const mine = this.privileged ? chosen : this.withoutForeignSchemas(chosen, remap);

    const sqlFile = this.value('SQLFILE');
    const job = this.jobName(`SYS_${sqlFile === undefined ? 'IMPORT' : 'SQL_FILE'}_${mode}`);
    const action = (this.value('TABLE_EXISTS_ACTION') ?? (filters.content === 'DATA_ONLY' ? 'APPEND' : 'SKIP')).toUpperCase() as TableExistsAction;
    const empty = exportedPaths(mine, 'TABLE', filters, this.privileged).length === 0;
    if (empty) this.lines.push(ORACLE_ERRORS.ORA_31655);
    if (mine !== chosen) this.lines.push(ORACLE_ERRORS.ORA_39154);
    const exitCode = empty || mine !== chosen ? EXIT_WITH_ERRORS : undefined;
    this.lines.push(`Master table "${this.user}"."${job}" successfully loaded/unloaded`, this.startingLine(job));
    this.audit('IMPORT', `JOB_TYPE=${mode};TABLE EXISTS=${action}`, filters.content === 'METADATA_ONLY');
    if (empty) return this.complete(job, exitCode);
    if (sqlFile !== undefined) return this.writeSqlFile(job, sqlFile, mine, dump.mode, filters);

    const report = new DataPumpEngine(this.db).import(mine, {
      ...filters, remapSchema: remap, tableExistsAction: action, createUsers: this.privileged && mode !== 'TABLE',
      remapTables: this.tableRemaps(), remapTablespaces: new Map((listOf(this.value('REMAP_TABLESPACE')) ?? []).map(pair => this.pairOf(pair)!)),
    }, transferLine);
    for (const section of report.sections) this.lines.push(`Processing object type ${qualifiedPath(dump.mode, section.path)}`, ...section.lines);
    this.lines.push(...report.warnings);
    this.errors += report.errors;
    return this.complete(job, this.errors === 0 ? exitCode : undefined);
  }

  private pairOf(text: string): [string, string] {
    const parts = text.split(':').map(nameArgument);
    return [parts[0], parts[parts.length - 1]];
  }

  private schemaRemap(): { from: string; to: string } | undefined {
    const spec = this.value('REMAP_SCHEMA');
    if (spec === undefined) return undefined;
    const [from, to] = this.pairOf(spec);
    return { from, to };
  }

  private tableRemaps(): ReadonlyMap<string, string> {
    return new Map((listOf(this.value('REMAP_TABLE')) ?? []).map(spec => {
      const [from, to] = spec.split(':');
      return [from.split('.').map(nameArgument).join('.'), nameArgument(to)];
    }));
  }

  private readDumpFiles(): DataPumpDump {
    const prefix = [ORACLE_ERRORS.ORA_39001, ORACLE_ERRORS.ORA_39000];
    const paths = (listOf(this.value('DUMPFILE')) ?? ['expdat.dmp']).flatMap(name => {
      if (!/%U/i.test(name)) return [this.filePath(name, 'READ', prefix)];
      const numbered = (index: number): string => this.filePath(name.replace(/%U/i, String(index).padStart(2, '0')), 'READ', prefix);
      const found: string[] = [];
      while (this.db.instance.readDeviceFile(numbered(found.length + 1)) !== null) found.push(numbered(found.length + 1));
      return found.length === 0 ? [numbered(1)] : found;
    });
    return DataPumpEngine.merge(paths.map(path => {
      const content = this.db.instance.readDeviceFile(path);
      if (content === null) return refuse(...prefix, oracleError(ORACLE_ERRORS.ORA_31640, path), ORACLE_ERRORS.ORA_27037, ...missingFileOsLines(7), '');
      const parsed = DataPumpEngine.parse(content);
      return parsed !== null ? this.deciphered(parsed)
        : refuse(...prefix, oracleError(ORACLE_ERRORS.ORA_31619, path), ORACLE_ERRORS.ORA_27072, ...osErrorLines('ENOENT', 4), osAdditionalInformation(1), osAdditionalInformation(8), '');
    }));
  }

  private selectFromDump(dump: DataPumpDump, mode: DataPumpMode): DataPumpDump {
    const objects = dump.objects ?? [];
    if (mode === 'SCHEMA') {
      const wanted = (listOf(this.value('SCHEMAS')) ?? []).map(nameArgument);
      const present = new Set([...dump.tables.map(entry => entry.schema), ...objects.map(object => object.owner), ...(dump.users ?? []).map(user => user.name)]);
      const missing = wanted.find(schema => !present.has(schema));
      if (missing !== undefined) refuse(ORACLE_ERRORS.ORA_39002, oracleError(ORACLE_ERRORS.ORA_39165, missing));
      return { ...dump, tables: dump.tables.filter(entry => wanted.includes(entry.schema)), objects: objects.filter(object => wanted.includes(object.owner)), users: dump.users?.filter(user => wanted.includes(user.name)) };
    }
    if (mode !== 'TABLE') return dump;
    const selections = this.tableSelections() ?? [];
    const matches = (selection: TableSelection, entry: DumpTableEntry): boolean => entry.schema === selection.schema
      && (entry.name === selection.pattern || (selection.pattern.includes('%') && likeRegExp(selection.pattern, null, '').test(entry.name)));
    const missing = selections.find(selection => !dump.tables.some(entry => matches(selection, entry)));
    if (missing !== undefined) refuse(ORACLE_ERRORS.ORA_39002, oracleError(ORACLE_ERRORS.ORA_39166, `${missing.schema}.${missing.pattern}`));
    const tables = dump.tables.filter(entry => selections.some(selection => matches(selection, entry)));
    const names = new Set(tables.map(entry => `${entry.schema}.${entry.name}`));
    return { ...dump, mode: 'TABLE', tables, users: [], objects: objects.filter(object => object.base?.type === 'TABLE' && names.has(`${object.owner}.${object.base.name}`)) };
  }

  private withoutForeignSchemas(dump: DataPumpDump, remap: { from: string; to: string } | undefined): DataPumpDump {
    const own = (schema: string): boolean => (remap?.from === schema ? remap.to : schema) === this.user;
    const tables = dump.tables.filter(entry => own(entry.schema));
    const objects = (dump.objects ?? []).filter(object => own(object.owner));
    return tables.length === dump.tables.length && objects.length === (dump.objects ?? []).length ? dump : { ...dump, tables, objects, users: [] };
  }

  private writeSqlFile(job: string, name: string, dump: DataPumpDump, sourceMode: DataPumpMode, filters: TransferFilters): number {
    const paths = exportedPaths(dump, sourceMode, { ...filters, content: 'METADATA_ONLY' }, this.privileged).filter(path => !/STATISTICS/.test(path));
    const text = [`-- CONNECT ${this.user}`, ...SQL_FILE_EVENTS.map(event => `ALTER SESSION SET EVENTS '${event}';`)];
    for (const path of paths) {
      if (path === 'PRE_SCHEMA/PROCACT_SCHEMA' && dump.source !== undefined) {
        this.lines.push(`Processing object type ${qualifiedPath(sourceMode, path)}`);
        text.push(`-- new object type path: ${qualifiedPath(sourceMode, path)}`, '', ...schemaInstantiation(dump.source), '/ ');
        continue;
      }
      const statements = this.statementsOf(dump, path, filters);
      if (statements.length === 0) continue;
      this.lines.push(`Processing object type ${qualifiedPath(sourceMode, path)}`);
      text.push(`-- new object type path: ${qualifiedPath(sourceMode, path)}`, ...statements.map(statement => `${statement.trim().replace(/;$/, '')};${PLSQL_PATHS.test(path) ? '\n/' : ''}`));
    }
    if (paths.includes('TABLE/TABLE')) text.push('-- fixup virtual columns... ', '-- done fixup virtual columns ');
    const target = this.filePath(name, 'WRITE', [ORACLE_ERRORS.ORA_39001, ORACLE_ERRORS.ORA_39000]);
    this.db.instance.writeDeviceFile(target, `${text.join('\n')}\n`, TEXT_FILE_MODE);
    return this.complete(job);
  }

  private statementsOf(dump: DataPumpDump, path: ObjectPath, filters: TransferFilters): string[] {
    const definitions = dump.tables.filter(entry => entry.definition?.paths.includes(path));
    switch (path) {
      case 'TABLE/TABLE': return definitions.map(entry => entry.definition!.table);
      case 'TABLE/INDEX/INDEX': return definitions.flatMap(entry => entry.definition!.indexes.map(index => index.statement));
      case 'TABLE/CONSTRAINT/CONSTRAINT': case 'TABLE/CONSTRAINT/REF_CONSTRAINT':
        return definitions.flatMap(entry => entry.definition!.constraints
          .filter(constraint => /FOREIGN KEY/.test(constraint.statement) === path.endsWith('REF_CONSTRAINT')).map(constraint => constraint.statement));
      default: return (dump.objects ?? []).filter(object => object.path === path && admittedBy(filters, path, object.name, object.base?.name ?? object.name)).flatMap(object => object.statements);
    }
  }
}

function keepPartitions(entry: DumpTableEntry, partitions: ReadonlySet<string>): void {
  const meta = { ...entry, rowCount: 0, partitioning: partitioningOf(entry) } as TableMeta;
  const wanted = (row: DumpTableEntry['rows'][number]): boolean => partitions.has(entry.partitioning?.partitions[locatePartition(meta, row.map(decodeCell))]?.name ?? '');
  entry.rows = entry.rows.filter(wanted);
  if (entry.definition !== undefined) entry.definition.partitions = [...partitions];
}

function exportedPaths(dump: DataPumpDump, mode: DataPumpMode, filters: TransferFilters, privileged: boolean): ObjectPath[] {
  const present = new Set<ObjectPath>();
  for (const entry of dump.tables) for (const path of entry.definition?.paths ?? []) if (admittedBy(filters, path, entry.name, entry.name)) present.add(path);
  for (const object of dump.objects ?? []) if (admittedBy(filters, object.path, object.name, object.base?.name ?? object.name)) present.add(object.path);
  const users = privileged && mode !== 'TABLE' ? dump.users ?? [] : [];
  const userPaths: [ObjectPath, boolean][] = [
    ['USER', users.length > 0], ['SYSTEM_GRANT', users.some(user => user.sysPrivileges.length > 0)], ['ROLE_GRANT', users.some(user => (user.roles?.length ?? 0) > 0)],
    ['DEFAULT_ROLE', users.length > 0], ['TABLESPACE_QUOTA', users.some(user => user.quotas.length > 0)], ['PRE_SCHEMA/PROCACT_SCHEMA', mode !== 'TABLE'],
    ['STATISTICS/MARKER', dump.tables.some(entry => entry.definition?.paths.includes('TABLE/STATISTICS/TABLE_STATISTICS') === true && (entry.rows.length > 0 || entry.definition.statistics !== null))],
  ];
  if (mode !== 'TABLE') userPaths.push(...SCHEMA_TABLE_PATHS.map((path): [ObjectPath, boolean] => [path, true]), ['TABLE/INDEX/INDEX', dump.tables.some(entry => entry.indexes?.some(index => index.iotTop !== true) === true)]);
  for (const [path, exists] of userPaths) if (exists && admittedBy(filters, path, '', '')) present.add(path);
  return EXPORT_ORDER.filter(path => present.has(path));
}
