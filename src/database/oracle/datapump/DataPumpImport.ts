import { RepeatedTexts } from '@/lib/repeatedTexts';
import { restoreNestedStorage } from '../nested/NestedStorage';
import { generatedConstraintName } from '../storage/ConstraintHolders';
import type { OracleDatabase } from '../OracleDatabase';
import type { OracleExecutor } from '../OracleExecutor';
import { asTypeInstance, typeInstanceCell } from '../functions/TypeInstance';
import type { CellValue, ConstraintMeta, StorageRow, TableMeta } from '../../engine/storage/BaseStorage';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import { PartitionAdmin } from '../partitioning/PartitionAdmin';
import {
  admittedBy, decodeCell, inTransferOrder, isSelectedPartition, partitioningOf, tableDataObjects,
  type DataPumpDump, type DumpTableEntry, type DumpUserEntry, type ImportOptions, type TableDataObject,
  isPartOfTable,
} from './DataPumpEngine';
import { objectLabel, type DumpObject } from './DumpObjects';
import type { WrappedKey } from '../security/TdeCipher';
import { IMPORT_ORDER, type ObjectPath } from './objectPaths';

export interface ImportSection {
  readonly path: ObjectPath;
  readonly lines: string[];
}

export interface ImportReport {
  readonly sections: ImportSection[];
  readonly warnings: string[];
  readonly errors: number;
}

export type DataObjectRenderer = (action: 'imported', object: TableDataObject) => string;

type TableFate = 'created' | 'loading' | 'skipped' | 'failed';

const ROWS_BEFORE_JUDGING_REPEATS = 1_024;
const GENERATED_NAME = /^SYS_C\d+$/;
const COMPILED_TYPES = new Set(['VIEW', 'PROCEDURE', 'FUNCTION', 'PACKAGE', 'PACKAGE_BODY', 'TRIGGER', 'TYPE']);

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const failingSql = (statement: string): string[] => ['', 'Failing sql is:', statement.replace(/\n\s*\)/g, ')').replace(/\(\s+/g, '(').replace(/\s+/g, ' ').trim(), ''];

export function schemaInstantiation(source: NonNullable<DataPumpDump['source']>): string[] {
  return ['BEGIN ', `sys.dbms_logrep_imp.instantiate_schema(schema_name=>SYS_CONTEXT('USERENV','CURRENT_SCHEMA'), export_db_name=>'${source.databaseName}', inst_scn=>'${source.scn}');`, 'COMMIT; ', 'END; '];
}

export class DataPumpImport {
  private readonly executor: OracleExecutor;
  private readonly sections = new Map<ObjectPath, string[]>();
  private readonly tableFates = new Map<string, TableFate>();
  private readonly existingObjects = new Set<string>();
  private readonly warnings: string[] = [];
  private readonly renamedConstraints = new Map<string, string>();
  private errors = 0;

  constructor(
    private readonly db: OracleDatabase,
    private readonly dump: DataPumpDump,
    private readonly opts: ImportOptions,
    private readonly renderDataObject: DataObjectRenderer = () => '',
  ) {
    this.executor = db.executorWithoutSession();
  }

  run(): ImportReport {
    this.importUsers();
    this.checkSchemas();
    const paths = new Set(IMPORT_ORDER.filter(path => this.isPresent(path)));
    for (const path of IMPORT_ORDER) {
      if (!paths.has(path)) continue;
      this.linesOf(path);
      if (path === 'TABLE/TABLE') this.importDefinitions();
      if (path === 'TABLE/TABLE_DATA') this.importData();
      if (path === 'TABLE/INDEX/INDEX') this.importIndexes();
      if (path === 'TABLE/CONSTRAINT/CONSTRAINT' || path === 'TABLE/CONSTRAINT/REF_CONSTRAINT') this.reportSkippedConstraints(path);
      if (path === 'TABLE/STATISTICS/TABLE_STATISTICS') this.importStatistics();
      for (const object of this.objects().filter(candidate => candidate.path === path)) this.importObject(object);
    }
    return {
      sections: IMPORT_ORDER.filter(path => paths.has(path)).map(path => ({ path, lines: this.linesOf(path) })),
      warnings: this.warnings,
      errors: this.errors,
    };
  }

  private linesOf(path: ObjectPath): string[] {
    const lines = this.sections.get(path) ?? [];
    this.sections.set(path, lines);
    return lines;
  }

  private fail(path: ObjectPath, ...lines: string[]): void {
    this.errors++;
    this.linesOf(path).push(...lines);
  }

  private admits(path: ObjectPath, name: string, baseName = name): boolean {
    return admittedBy(this.opts, path, name, baseName);
  }

  private objects(): DumpObject[] {
    return (this.dump.objects ?? []).filter(object => this.admits(object.path, object.name, object.base?.name));
  }

  private tables(path: ObjectPath): DumpTableEntry[] {
    return this.dump.tables.filter(entry => (entry.definition === undefined || entry.definition.paths.includes(path)) && this.admits(path, entry.name));
  }

  private isPresent(path: ObjectPath): boolean {
    switch (path) {
      case 'USER': case 'DEFAULT_ROLE': return this.users().length > 0 && this.admits(path, '');
      case 'SYSTEM_GRANT': return this.admits(path, '') && this.users().some(user => user.sysPrivileges.length > 0);
      case 'ROLE_GRANT': return this.admits(path, '') && this.users().some(user => (user.roles?.length ?? 0) > 0);
      case 'TABLESPACE_QUOTA': return this.admits(path, '') && this.users().some(user => user.quotas.length > 0);
      case 'PRE_SCHEMA/PROCACT_SCHEMA': return this.dump.mode !== 'TABLE' && this.dump.source !== undefined && this.admits(path, '');
      case 'STATISTICS/MARKER': return this.admits(path, '') && this.tables('TABLE/STATISTICS/TABLE_STATISTICS').length > 0;
      case 'TABLE/TABLE': case 'TABLE/TABLE_DATA': case 'TABLE/INDEX/INDEX': case 'TABLE/CONSTRAINT/CONSTRAINT': case 'TABLE/CONSTRAINT/REF_CONSTRAINT':
      case 'TABLE/INDEX/STATISTICS/INDEX_STATISTICS': case 'TABLE/STATISTICS/TABLE_STATISTICS': return this.tables(path).length > 0;
      default: return this.objects().some(object => object.path === path);
    }
  }

  private targetSchema(schema: string): string {
    return this.opts.remapSchema?.from === schema ? this.opts.remapSchema.to : schema;
  }

  private targetCluster(entry: DumpTableEntry): DumpTableEntry['cluster'] {
    return entry.cluster === undefined ? undefined : { ...entry.cluster, schema: this.targetSchema(entry.cluster.schema) };
  }

  private missesItsCluster(entry: DumpTableEntry): boolean {
    const cluster = this.targetCluster(entry);
    return cluster !== undefined && this.db.storage.getCluster(cluster.schema, cluster.name) === undefined;
  }

  private targetTable(entry: DumpTableEntry): string {
    return this.renamedTable(entry.schema, entry.name);
  }

  private renamedTable(schema: string, name: string): string {
    return this.opts.remapTables?.get(`${schema}.${name}`) ?? this.opts.remapTables?.get(name) ?? name;
  }

  private targetTablespace(tablespace: string | undefined): string | undefined {
    return tablespace === undefined ? undefined : this.opts.remapTablespaces?.get(tablespace) ?? tablespace;
  }

  private remapped(statement: string): string {
    const remap = this.opts.remapSchema;
    const inTarget = remap === undefined ? statement : statement.split(`"${remap.from}".`).join(`"${remap.to}".`);
    return [...(this.opts.remapTablespaces ?? [])].reduce((text, [from, to]) => text.split(`TABLESPACE "${from}"`).join(`TABLESPACE "${to}"`), inTarget);
  }

  private users(): readonly DumpUserEntry[] {
    return this.opts.createUsers === true ? this.dump.users ?? [] : [];
  }

  private importUsers(): void {
    for (const user of this.users()) {
      const target = this.targetSchema(user.name);
      const report = this.admits('USER', user.name);
      if (this.db.catalog.userExists(target)) {
        if (report) this.fail('USER', oracleError(ORACLE_ERRORS.ORA_31684, `USER:"${target}"`), '');
      } else if (report) this.createUser(target, user);
      if (!this.db.catalog.userExists(target)) continue;
      if (this.admits('SYSTEM_GRANT', user.name)) {
        for (const privilege of user.sysPrivileges) this.attempt('SYSTEM_GRANT', 'SYSTEM_GRANT', `GRANT ${privilege} TO "${target}"`);
      }
      if (this.admits('ROLE_GRANT', user.name)) {
        for (const { role, adminOption } of user.roles ?? []) this.attempt('ROLE_GRANT', 'ROLE_GRANT', `GRANT "${role}" TO "${target}"${adminOption ? ' WITH ADMIN OPTION' : ''}`);
      }
    }
  }

  private createUser(name: string, user: DumpUserEntry): void {
    const quotas = user.quotas.map(q => ` QUOTA ${q.maxBytes === -1 ? 'UNLIMITED' : q.maxBytes} ON ${q.tablespace}`).join('');
    const password = (user.password ?? 'Oracle_123').replace(/"/g, '');
    this.attempt('USER', `USER:"${name}"`, `CREATE USER "${name}" IDENTIFIED BY "${password}" DEFAULT TABLESPACE ${this.targetTablespace(user.defaultTablespace)} TEMPORARY TABLESPACE ${user.temporaryTablespace} PROFILE ${user.profile}${quotas}`);
  }

  private attempt(path: ObjectPath, label: string, statement: string): boolean {
    try {
      this.db.executeSql(this.executor, statement);
      return true;
    } catch (error) {
      this.fail(path, oracleError(ORACLE_ERRORS.ORA_39083, label), messageOf(error), ...failingSql(statement));
      return false;
    }
  }

  private checkSchemas(): void {
    const source = this.dump.source;
    if (source === undefined || this.dump.mode === 'TABLE' || !this.admits('PRE_SCHEMA/PROCACT_SCHEMA', '')) return;
    const schemas = new Set([...this.dump.tables.map(entry => entry.schema), ...(this.dump.objects ?? []).map(object => object.owner)].map(schema => this.targetSchema(schema)));
    for (const schema of schemas) {
      if (this.db.catalog.userExists(schema)) continue;
      this.failOnMissingSchema('PRE_SCHEMA/PROCACT_SCHEMA', 'PROCACT_SCHEMA', schema,
        schemaInstantiation(source).join('\n'));
    }
  }

  private failOnMissingSchema(path: ObjectPath, type: string, schema: string, statement: string): void {
    this.fail(path, oracleError(ORACLE_ERRORS.ORA_39083, type), oracleError(ORACLE_ERRORS.ORA_31625, schema), ORACLE_ERRORS.ORA_01435, ...failingSql(statement));
  }

  private importDefinitions(): void {
    const lines = this.linesOf('TABLE/TABLE');
    for (const entry of this.tables('TABLE/TABLE')) {
      const schema = this.targetSchema(entry.schema);
      const name = this.targetTable(entry);
      const label = `"${schema}"."${name}"`;
      const tablespace = this.targetTablespace(entry.tablespace);
      const obstacle = !this.db.catalog.userExists(schema) ? oracleError(ORACLE_ERRORS.ORA_01918, schema)
        : tablespace !== undefined && this.db.storage.getTablespace(tablespace) === undefined ? oracleError(ORACLE_ERRORS.ORA_00959, tablespace)
        : entry.definition !== undefined && this.missesItsCluster(entry) && !this.db.storage.tableExists(schema, name) ? ORACLE_ERRORS.ORA_00943 : null;
      if (obstacle !== null) {
        this.fail('TABLE/TABLE', oracleError(ORACLE_ERRORS.ORA_39083, `TABLE:${label}`), obstacle, ...failingSql(this.remapped(entry.definition?.table ?? '')));
        this.tableFates.set(`${schema}.${name}`, 'failed');
        continue;
      }
      if (this.db.storage.tableExists(schema, name)) {
        const locked = this.keyProblem(this.db.storage.tablespaceKeyOf(schema, name));
        if (locked !== null && this.opts.tableExistsAction === 'REPLACE') {
          this.fail('TABLE/TABLE', oracleError(ORACLE_ERRORS.ORA_39121, label), locked, locked, '');
          this.tableFates.set(`${schema}.${name}`, 'skipped');
          continue;
        }
        const action = this.opts.tableExistsAction;
        if (action === 'SKIP') {
          this.fail('TABLE/TABLE', oracleError(ORACLE_ERRORS.ORA_39151, label), '');
          this.tableFates.set(`${schema}.${name}`, 'skipped');
          continue;
        }
        if (action === 'APPEND' || action === 'TRUNCATE') {
          if (action === 'TRUNCATE') this.db.storage.truncateTable(schema, name);
          lines.push(action === 'APPEND'
            ? `Table ${label} exists. Data will be appended to existing table but all dependent metadata will be skipped due to table_exists_action of append`
            : `Table ${label} exists and has been truncated. Data will be loaded but all dependent metadata will be skipped due to table_exists_action of truncate`);
          this.tableFates.set(`${schema}.${name}`, 'loading');
          continue;
        }
        this.db.storage.dropTable(schema, name);
      }
      const tablespaceKey = tablespace === undefined ? undefined : this.db.storage.getTablespace(tablespace)?.encryption?.key;
      const locked = this.keyProblem(tablespaceKey ?? (entry.columns.some(column => column.encryption !== undefined) ? 'ACTIVE' : undefined));
      if (locked !== null) {
        this.fail('TABLE/TABLE', oracleError(ORACLE_ERRORS.ORA_39083, `TABLE:${label}`), locked, ...failingSql(this.remapped(entry.definition?.table ?? '')));
        this.tableFates.set(`${schema}.${name}`, 'failed');
        continue;
      }
      this.createTable(schema, name, tablespace, entry);
      this.tableFates.set(`${schema}.${name}`, 'created');
    }
  }

  private keyProblem(key: WrappedKey | 'ACTIVE' | undefined): string | null {
    if (key === undefined) return null;
    const { keystore } = this.db.instance;
    try {
      if (key === 'ACTIVE') keystore.requireMasterKey();
      else keystore.requireKeyOf(key.masterKeyId);
      return null;
    } catch (error) {
      return messageOf(error);
    }
  }

  private createTable(schema: string, name: string, tablespace: string | undefined, entry: DumpTableEntry): void {
    const constraints = entry.constraints.filter(c => isPartOfTable(c, entry.attributes ?? {}) || this.admits(c.type === 'FOREIGN_KEY' ? 'TABLE/CONSTRAINT/REF_CONSTRAINT' : 'TABLE/CONSTRAINT/CONSTRAINT', c.name, entry.name));
    const indexes = this.indexesOf(entry, constraints);
    const encryption = entry.columns.find(column => column.encryption !== undefined)?.encryption;
    this.db.storage.createTable({
      ...entry.attributes,
      ...(encryption === undefined ? {} : { encryptionKey: this.db.storage.newDataKey(encryption.algorithm, this.db.instance.keystore.requireMasterKey()) }),
      ...(entry.nested === undefined ? {} : { nestedColumns: entry.nested.columns.map(column => ({ ...column, typeOwner: this.targetSchema(column.typeOwner) })) }),
      schema, name, columns: entry.columns.map(column => this.retyped(column)), tablespace, cluster: this.targetCluster(entry), rowCount: 0, partitioning: partitioningOf(entry),
      constraints: name === entry.name ? constraints : constraints.map(c => (GENERATED_NAME.test(c.name) ? { ...c, name: this.renamed(c.name) } : c)),
    });
    restoreNestedStorage(this.db.storage, schema, (entry.nested?.tables ?? []).map(({ meta, indexes: held }) => ({
      meta: { ...meta, nestedIn: name, rowCount: 0, ...(meta.elementType === undefined ? {} : { elementType: this.movedName(meta.elementType) }), columns: meta.columns.map(column => this.retyped(column)) }, indexes: held,
    })));
    for (const index of indexes) this.createIndex(schema, name, entry, index);
  }

  private retyped<Column extends TableMeta['columns'][number]>(column: Column): Column {
    return { ...column, dataType: { ...column.dataType, name: this.movedName(String(column.dataType.name)) } };
  }

  private movedName(name: string): string {
    const owner = name.includes('.') ? name.slice(0, name.indexOf('.')) : '';
    return owner === '' ? name : `${this.targetSchema(owner)}${name.slice(owner.length)}`;
  }

  private heldCell(cell: CellValue, texts: RepeatedTexts | undefined): CellValue {
    return typeof cell === 'string' ? texts?.once(cell) ?? cell : this.ownedCell(cell);
  }

  private ownedCell(cell: CellValue): CellValue {
    const { remapSchema } = this.opts;
    const instance = remapSchema === undefined ? null : asTypeInstance(cell);
    return instance === null ? cell : typeInstanceCell(instance.ownedBy(remapSchema!.from, remapSchema!.to));
  }

  private renamed(name: string): string {
    const known = this.renamedConstraints.get(name) ?? generatedConstraintName(this.db.storage, () => this.db.instance.nextSysConstraintId());
    this.renamedConstraints.set(name, known);
    return known;
  }

  private indexesOf(entry: DumpTableEntry, constraints: readonly ConstraintMeta[]): NonNullable<DumpTableEntry['indexes']> {
    const keyIndexes = new Set(entry.constraints.filter(c => c.type === 'PRIMARY_KEY' || c.type === 'UNIQUE').map(c => c.name));
    const kept = new Set(constraints.map(c => c.name));
    return (entry.indexes ?? []).filter(index => (keyIndexes.has(index.name) ? kept.has(index.name) : index.iotTop === true || this.admits('TABLE/INDEX/INDEX', index.name, entry.name)));
  }

  private createIndex(schema: string, table: string, entry: DumpTableEntry, index: NonNullable<DumpTableEntry['indexes']>[number]): void {
    const name = table !== entry.name && GENERATED_NAME.test(index.name) ? this.renamed(index.name) : index.name;
    const owner = index.owner === undefined ? schema : this.targetSchema(index.owner);
    if (this.db.storage.getIndexes(owner).some(existing => existing.name === name)) return;
    this.db.storage.createIndex(owner, { ...index, name, tableSchema: schema, tableName: table, tablespace: this.targetTablespace(index.tablespace) });
  }

  private importIndexes(): void {
    for (const entry of this.tables('TABLE/INDEX/INDEX')) {
      const schema = this.targetSchema(entry.schema);
      const name = this.targetTable(entry);
      const fate = this.tableFates.get(`${schema}.${name}`);
      if (fate === 'failed') {
        for (const index of entry.definition?.indexes ?? []) this.failDependent('TABLE/INDEX/INDEX', `INDEX:"${schema}"."${index.name}"`, `TABLE:"${schema}"."${name}"`);
      }
      if (fate !== undefined || !this.db.storage.tableExists(schema, name)) continue;
      for (const index of this.indexesOf(entry, [])) this.createIndex(schema, name, entry, index);
    }
  }

  private failDependent(path: ObjectPath, label: string, base: string): void {
    this.fail(path, oracleError(ORACLE_ERRORS.ORA_39112, label, base), '');
  }

  private reportSkippedConstraints(path: 'TABLE/CONSTRAINT/CONSTRAINT' | 'TABLE/CONSTRAINT/REF_CONSTRAINT'): void {
    for (const entry of this.tables(path)) {
      const schema = this.targetSchema(entry.schema);
      const name = this.targetTable(entry);
      if (this.tableFates.get(`${schema}.${name}`) !== 'failed') continue;
      const wanted = entry.constraints.filter(c => (path.endsWith('REF_CONSTRAINT') ? c.type === 'FOREIGN_KEY' : !isPartOfTable(c, entry.attributes ?? {}) && c.type !== 'FOREIGN_KEY'));
      for (const constraint of wanted) this.failDependent(path, `${path.endsWith('REF_CONSTRAINT') ? 'REF_CONSTRAINT' : 'CONSTRAINT'}:"${schema}"."${constraint.name}"`, `TABLE:"${schema}"."${name}"`);
    }
  }

  private importData(): void {
    const lines = this.linesOf('TABLE/TABLE_DATA');
    for (const entry of inTransferOrder(this.tables('TABLE/TABLE_DATA'))) {
      const schema = this.targetSchema(entry.schema);
      const name = this.targetTable(entry);
      const fate = this.tableFates.get(`${schema}.${name}`);
      if (fate === 'skipped' || fate === 'failed') continue;
      const meta = this.db.storage.getTableMeta(schema, name);
      if (meta === undefined) {
        this.fail('TABLE/TABLE_DATA', oracleError(ORACLE_ERRORS.ORA_39034, `TABLE_DATA:"${schema}"."${name}"`), '');
        continue;
      }
      const textsOf = meta.columns.map(() => new RepeatedTexts(ROWS_BEFORE_JUDGING_REPEATS));
      const rows: StorageRow[] = entry.rows.map(row => row.map((cell, at) => this.heldCell(decodeCell(cell), textsOf[at])));
      const refusal = fate === 'created' ? null : this.keyProblem(this.db.storage.tablespaceKeyOf(schema, name) ?? meta.encryptionKey) ?? this.refusalOf(schema, name, meta, rows);
      if (refusal !== null) {
        this.fail('TABLE/TABLE_DATA', oracleError(ORACLE_ERRORS.ORA_31693, `"${schema}"."${name}"`), refusal, '');
        continue;
      }
      this.loadRows(schema, name, meta, rows);
      lines.push(...tableDataObjects(entry).filter(part => isSelectedPartition(entry, part.partition)).map(part => this.renderDataObject('imported', { ...part, schema, table: part.table === entry.name ? name : part.table })));
    }
  }

  private refusalOf(schema: string, name: string, meta: TableMeta, rows: readonly StorageRow[]): string | null {
    try {
      for (const row of rows) this.executor.assertRowAllowed(schema, name, meta, row);
      return null;
    } catch (error) {
      return messageOf(error);
    }
  }

  private loadRows(schema: string, name: string, meta: TableMeta, rows: StorageRow[]): void {
    const router = new PartitionAdmin(this.db.storage, () => null);
    for (const row of rows) router.routeInsert(meta, row);
    this.db.storage.insertRows(schema, name, rows);
  }

  private importStatistics(): void {
    for (const entry of this.tables('TABLE/STATISTICS/TABLE_STATISTICS')) {
      const schema = this.targetSchema(entry.schema);
      const name = this.targetTable(entry);
      const statistics = entry.definition?.statistics ?? null;
      if (statistics !== null && this.tableFates.get(`${schema}.${name}`) === 'created') this.db.instance.statistics.loadTableStatistics(schema, name, statistics);
    }
  }

  private importObject(source: DumpObject): void {
    const owner = this.targetSchema(source.owner);
    const label = source.label === undefined ? undefined : source.label.split(`"${source.owner}".`).join(`"${owner}".`);
    const object: DumpObject = { ...source, owner, label };
    const baseName = source.base === undefined ? '' : this.renamedTable(source.owner, source.base.name);
    const statements = source.statements.map(statement => this.remapped(statement).split(`"${owner}"."${source.base?.name}"`).join(`"${owner}"."${baseName}"`));
    const base = source.base === undefined ? null : { type: source.base.type, name: baseName, label: `${source.base.type}:"${owner}"."${baseName}"` };
    if (base?.type === 'TABLE') {
      const fate = this.tableFates.get(`${owner}.${base.name}`);
      if (fate === 'failed') return this.failDependent(source.path, objectLabel(object), base.label);
      if (fate === 'skipped' || fate === 'loading') return;
    }
    if (base !== null && this.existingObjects.has(base.label) && object.type !== 'PACKAGE_BODY') {
      return this.fail(source.path, oracleError(ORACLE_ERRORS.ORA_39111, objectLabel(object), base.label), '');
    }
    const isDependentAction = object.type === 'COMMENT' || object.type === 'OBJECT_GRANT' || object.type.startsWith('ALTER_');
    if (!isDependentAction) {
      if (!this.db.catalog.userExists(owner)) return this.failOnMissingSchema(source.path, object.type, owner, statements[0]);
      if (this.statusOf(object) !== null) {
        this.existingObjects.add(objectLabel(object));
        return this.fail(source.path, oracleError(ORACLE_ERRORS.ORA_31684, objectLabel(object)), '');
      }
    }
    const created = statements.every(statement => this.attempt(source.path, isDependentAction ? object.type : objectLabel(object), statement));
    if (!created || !COMPILED_TYPES.has(object.type) || this.statusOf(object) !== 'INVALID') return;
    this.errors++;
    this.warnings.push(oracleError(ORACLE_ERRORS.ORA_39082, objectLabel(object)), '');
  }

  private statusOf(object: DumpObject): string | null {
    const quoted = (text: string): string => `'${text.replace(/'/g, "''")}'`;
    const rows = this.db.executeSql(this.executor,
      `SELECT status FROM dba_objects WHERE owner = ${quoted(object.owner)} AND object_name = ${quoted(object.name)} AND object_type = ${quoted(object.type.replace('_', ' '))}`).rows;
    return rows.length === 0 ? null : String(rows[0][0]);
  }
}
