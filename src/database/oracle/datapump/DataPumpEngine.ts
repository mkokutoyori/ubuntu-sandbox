import { WallDate } from '../functions/dateSupport';


import type { OracleDatabase } from '../OracleDatabase';
import type { TableMeta, StorageRow, CellValue, IndexMeta } from '../../engine/storage/BaseStorage';
import { PartitionAdmin } from '../partitioning/PartitionAdmin';
import { hostNowDate } from '../time/OracleHostClock';
import type { NamePredicate, TableQuery } from './DataPumpFilters';

/** Serialized cell — Dates need an explicit envelope to survive JSON. */
type DumpCell = string | number | boolean | null | { $date: string };

export interface DumpPartitioning {
  type: NonNullable<TableMeta['partitioning']>['type'];
  columns: string[];
  interval?: string;
  hashPartitionCount?: number;
  partitions: { name: string; highValue?: string; tablespace?: string; interval?: boolean; bounds: DumpCell[] }[];
}

export interface DumpTableEntry {
  schema: string;
  name: string;
  columns: TableMeta['columns'];
  constraints: TableMeta['constraints'];
  tablespace?: string;
  partitioning?: DumpPartitioning;
  indexes?: IndexMeta[];
  rows: DumpCell[][];
}

export interface DumpUserEntry {
  name: string;
  password?: string;
  defaultTablespace: string;
  temporaryTablespace: string;
  profile: string;
  sysPrivileges: string[];
  quotas: { tablespace: string; maxBytes: number }[];
}

/** On-disk dump file payload (JSON inside the .dmp file). */
export interface DataPumpDump {
  format: 'ORACLE-SIM-DATAPUMP';
  version: 1;
  mode: 'FULL' | 'SCHEMA' | 'TABLE';
  exportedAt: string;
  tables: DumpTableEntry[];
  users?: DumpUserEntry[];
}

export interface TransferFilters {
  content?: 'ALL' | 'DATA_ONLY' | 'METADATA_ONLY';
  includeTable?: NamePredicate | null;
  excludeTable?: NamePredicate | null;
  query?: TableQuery | null;
}

export interface ExportOptions extends TransferFilters {
  schemas?: string[];
  /** TABLES= entries, possibly schema-qualified. */
  tables?: string[];
  full?: boolean;
}

export type TableExistsAction = 'SKIP' | 'APPEND' | 'TRUNCATE' | 'REPLACE';

export interface ImportOptions extends TransferFilters {
  remapSchema?: { from: string; to: string };
  tableExistsAction: TableExistsAction;
  schemas?: string[];
  tables?: string[];
  createUsers?: boolean;
}

export interface TransferReport {
  errors?: number;
  /** Per-table CLI lines (". . exported …" / ORA- diagnostics). */
  lines: string[];
  tables: number;
  rows: number;
}

/** Schemas that never travel in a dump — Oracle excludes the dictionary. */
export const EXCLUDED_SCHEMAS: ReadonlySet<string> = new Set(['SYS', 'SYSTEM', 'OUTLN', 'DBSNMP', 'AUDSYS', 'CTXSYS', 'XDB']);

/**
 * Data Pump engine: real export/import against the simulated database.
 * expdp serializes table metadata and rows; impdp recreates them with
 * Oracle's TABLE_EXISTS_ACTION and REMAP_SCHEMA semantics — the dump
 * file is a faithful transport, not a cosmetic artifact.
 */
export class DataPumpEngine {
  constructor(private readonly db: OracleDatabase) {}

  export(opts: ExportOptions): { dump: DataPumpDump; report: TransferReport } {
    const storage = this.db.storage;
    const mode: DataPumpDump['mode'] = opts.full ? 'FULL' : opts.tables ? 'TABLE' : 'SCHEMA';
    const schemas = opts.full
      ? storage.getSchemas().filter(s => !EXCLUDED_SCHEMAS.has(s.toUpperCase()))
      : (opts.schemas ?? []).map(s => s.toUpperCase());
    const tableFilter = opts.tables?.map(t => t.toUpperCase());

    const entries: DumpTableEntry[] = [];
    const lines: string[] = [];
    const users = opts.tables ? [] : schemas.filter(schema => this.db.catalog.userExists(schema)).map(schema => this.userEntryOf(schema));
    let rowTotal = 0;

    for (const schema of schemas) {
      for (const name of storage.getTableNames(schema)) {
        if (tableFilter && !tableFilter.some(t => t === name || t === `${schema}.${name}`)) continue;
        if (opts.includeTable && !opts.includeTable(name)) continue;
        if (opts.excludeTable && opts.excludeTable(name)) continue;
        const meta = storage.getTableMeta(schema, name)!;
        const rows = opts.content === 'METADATA_ONLY' ? [] : this.rowsOf(schema, name, opts.query ?? null);
        entries.push({
          schema, name,
          columns: meta.columns,
          constraints: meta.constraints,
          tablespace: meta.tablespace,
          partitioning: meta.partitioning ? {
            type: meta.partitioning.type,
            columns: meta.partitioning.columns,
            interval: meta.partitioning.interval,
            hashPartitionCount: meta.partitioning.hashPartitionCount,
            partitions: meta.partitioning.partitions.map(p => ({
              name: p.name, highValue: p.highValue, tablespace: p.tablespace, interval: p.interval,
              bounds: (p.bounds ?? []).map(b => (typeof b === 'object' && b !== null && !(b instanceof Date) ? '$' + (b as { kind: string }).kind : encodeCell(b as CellValue))),
            })),
          } : undefined,
          indexes: storage.getIndexes(schema).filter(i => i.tableName.toUpperCase() === name.toUpperCase()).map(i => ({ ...i })),
          rows: rows.map(r => r.map(encodeCell)),
        });
        rowTotal += rows.length;
        if (opts.content !== 'METADATA_ONLY') {
          lines.push(`. . exported "${schema}"."${name}"${' '.repeat(Math.max(1, 40 - schema.length - name.length))}${rows.length} rows`);
        }
      }
    }

    return {
      dump: {
        format: 'ORACLE-SIM-DATAPUMP',
        version: 1,
        mode,
        exportedAt: hostNowDate().toISOString(),
        tables: entries,
        users,
      },
      report: { lines, tables: entries.length, rows: rowTotal },
    };
  }

  /** Parse a dump file's content; null when it is not a valid dump. */
  static split(dump: DataPumpDump, files: number): DataPumpDump[] {
    return Array.from({ length: Math.max(1, files) }, (_, index) => ({
      ...dump,
      tables: dump.tables.filter((_table, position) => position % Math.max(1, files) === index),
      users: index === 0 ? dump.users : undefined,
    }));
  }

  static merge(dumps: readonly DataPumpDump[]): DataPumpDump {
    const [first, ...others] = dumps;
    return { ...first, tables: dumps.flatMap(d => d.tables), users: first.users ?? others.find(d => d.users)?.users };
  }

  static parse(content: string): DataPumpDump | null {
    try {
      const parsed = JSON.parse(content) as DataPumpDump;
      if (parsed && parsed.format === 'ORACLE-SIM-DATAPUMP' && Array.isArray(parsed.tables)) return parsed;
      return null;
    } catch {
      return null;
    }
  }

  import(dump: DataPumpDump, opts: ImportOptions): TransferReport {
    const storage = this.db.storage;
    const lines: string[] = [];
    let tables = 0;
    let rowTotal = 0;
    let skipped = 0;

    const wantedSchemas = opts.schemas?.map(s => s.toUpperCase());
    const wantedTables = opts.tables?.map(t => t.toUpperCase());
    const remapOf = (schema: string): string => opts.remapSchema && schema === opts.remapSchema.from.toUpperCase()
      ? opts.remapSchema.to.toUpperCase() : schema;
    for (const user of dump.users ?? []) {
      if (wantedTables || (wantedSchemas && !wantedSchemas.includes(user.name))) continue;
      const target = remapOf(user.name);
      if (opts.createUsers !== true || this.db.catalog.userExists(target)) continue;
      this.createUser(target, user);
    }

    for (const entry of dump.tables) {
      if (wantedSchemas && !wantedSchemas.includes(entry.schema)) continue;
      if (wantedTables && !wantedTables.some(t => t === entry.name || t === `${entry.schema}.${entry.name}`)) continue;
      if (opts.includeTable && !opts.includeTable(entry.name)) continue;
      if (opts.excludeTable && opts.excludeTable(entry.name)) continue;
      const targetSchema = opts.remapSchema && entry.schema === opts.remapSchema.from.toUpperCase()
        ? opts.remapSchema.to.toUpperCase()
        : entry.schema;

      // Real impdp cannot conjure the target user (outside FULL mode):
      // ORA-01918 per affected object.
      if (!this.db.catalog.userExists(targetSchema)) {
        lines.push(`ORA-39083: Object type TABLE:"${targetSchema}"."${entry.name}" failed to create with error:`);
        lines.push(`ORA-01918: user '${targetSchema}' does not exist`);
        continue;
      }

      const rows: StorageRow[] = opts.content === 'METADATA_ONLY' ? [] : entry.rows.map(r => r.map(decodeCell));
      const exists = storage.tableExists(targetSchema, entry.name);

      if (exists) {
        switch (opts.tableExistsAction) {
          case 'SKIP':
            lines.push(`ORA-39151: Table "${targetSchema}"."${entry.name}" exists. All dependent metadata and data will be skipped due to table_exists_action of skip`);
            skipped++;
            continue;
          case 'APPEND':
            this.loadRows(targetSchema, entry.name, rows);
            break;
          case 'TRUNCATE':
            storage.truncateTable(targetSchema, entry.name);
            this.loadRows(targetSchema, entry.name, rows);
            break;
          case 'REPLACE':
            storage.dropTable(targetSchema, entry.name);
            this.createFromEntry(targetSchema, entry, rows);
            break;
        }
      } else {
        this.createFromEntry(targetSchema, entry, rows);
      }

      tables++;
      rowTotal += rows.length;
      if (opts.content !== 'METADATA_ONLY') {
        lines.push(`. . imported "${targetSchema}"."${entry.name}"${' '.repeat(Math.max(1, 40 - targetSchema.length - entry.name.length))}${rows.length} rows`);
      }
    }

    return { lines, tables, rows: rowTotal, errors: skipped };
  }

  private rowsOf(schema: string, name: string, query: TableQuery | null): StorageRow[] {
    if (query === null || (query.table !== null && query.table !== name && query.table !== `${schema}.${name}`)) {
      return this.db.storage.getRows(schema, name);
    }
    const { executor } = this.db.connectAsSysdba();
    const result = this.db.executeSql(executor, `SELECT * FROM ${schema}.${name} ${query.where}`);
    return result.rows as StorageRow[];
  }

  private userEntryOf(schema: string): DumpUserEntry {
    const catalog = this.db.catalog;
    const user = catalog.getUser(schema)!;
    const engine = catalog.getSecurityEngine();
    return {
      name: schema,
      password: catalog.getStoredPassword(schema),
      defaultTablespace: user.defaultTablespace,
      temporaryTablespace: user.temporaryTablespace,
      profile: user.profile,
      sysPrivileges: catalog.getUserPrivileges(schema).map(p => p.privilege),
      quotas: (engine?.quotas.getUserQuotas(schema) ?? []).map(q => ({ tablespace: q.tablespace, maxBytes: q.maxBytes })),
    };
  }

  private createUser(name: string, user: DumpUserEntry): void {
    const { executor } = this.db.connectAsSysdba();
    const quotas = user.quotas.map(q => ` QUOTA ${q.maxBytes === -1 ? 'UNLIMITED' : q.maxBytes} ON ${q.tablespace}`).join('');
    const password = (user.password ?? 'Oracle_123').replace(/"/g, '');
    this.db.executeSql(executor, `CREATE USER ${name} IDENTIFIED BY "${password}" DEFAULT TABLESPACE ${user.defaultTablespace} TEMPORARY TABLESPACE ${user.temporaryTablespace} PROFILE ${user.profile}${quotas}`);
    for (const privilege of user.sysPrivileges) this.db.executeSql(executor, `GRANT ${privilege} TO ${name}`);
  }

  private createFromEntry(schema: string, entry: DumpTableEntry, rows: StorageRow[]): void {
    const partitioning = entry.partitioning;
    this.db.storage.createTable({
      schema,
      name: entry.name,
      columns: entry.columns,
      constraints: entry.constraints,
      tablespace: entry.tablespace,
      rowCount: 0,
      partitioning: partitioning ? {
        type: partitioning.type,
        columns: partitioning.columns,
        interval: partitioning.interval,
        hashPartitionCount: partitioning.hashPartitionCount,
        partitions: partitioning.partitions.map(p => ({
          name: p.name, highValue: p.highValue, tablespace: p.tablespace, interval: p.interval,
          bounds: p.bounds.map(b => (b === '$MAXVALUE' ? { kind: 'MAXVALUE' as const } : b === '$DEFAULT' ? { kind: 'DEFAULT' as const } : decodeCell(b))),
        })),
      } : undefined,
    });
    for (const index of entry.indexes ?? []) {
      if (!this.db.storage.getIndexes(schema).some(existing => existing.name === index.name)) this.db.storage.createIndex(schema, { ...index });
    }
    this.loadRows(schema, entry.name, rows);
  }

  private loadRows(schema: string, table: string, rows: StorageRow[]): void {
    const meta = this.db.storage.getTableMeta(schema, table)!;
    const router = new PartitionAdmin(this.db.storage, () => null);
    for (const row of rows) router.routeInsert(meta, schema, table, row);
    this.db.storage.insertRows(schema, table, rows);
  }
}

function encodeCell(v: CellValue): DumpCell {
  if (v instanceof Date) return { $date: v.toISOString() };
  return v as DumpCell;
}

function decodeCell(v: DumpCell): CellValue {
  if (v !== null && typeof v === 'object' && '$date' in v) return new WallDate(v.$date);
  return v as CellValue;
}
