import { nestedStorageOf, valueAt, type NestedStorageTable } from '../nested/NestedStorage';
import { itemPath } from '../nested/UserTypeColumns';
import { asTypeInstance, parseCells } from '../functions/TypeInstance';
import { WallDate } from '../functions/dateSupport';


import type { OracleDatabase } from '../OracleDatabase';
import type { ConstraintMeta, TableMeta, StorageRow, CellValue, IndexMeta } from '../../engine/storage/BaseStorage';
import { hostNowDate } from '../time/OracleHostClock';
import type { UnloadedStatistics } from '../statistics/StatisticsManager';
import { locatePartition } from '../partitioning/PartitionRouter';
import { DictionaryDdl } from '../metadata/DictionaryDdl';
import { storedValueLength } from '../storage/BlockModel';
import { filterMatches, type ObjectFilter, type TableQuery } from './DataPumpFilters';
import { collectDumpObjects, type DumpObject } from './DumpObjects';
import { DataPumpImport, type DataObjectRenderer, type ImportReport } from './DataPumpImport';
import type { SealedPart } from './DumpSealing';
import type { ObjectPath } from './objectPaths';

/** Serialized cell — Dates need an explicit envelope to survive JSON. */
export type DumpCell = string | number | boolean | null | { $date: string };

export interface DumpPartitioning {
  type: NonNullable<TableMeta['partitioning']>['type'];
  columns: string[];
  interval?: string;
  hashPartitionCount?: number;
  partitions: { name: string; highValue?: string; tablespace?: string; interval?: boolean; bounds: DumpCell[] }[];
}

const CARRIED_ATTRIBUTES = ['temporary', 'onCommit', 'organizationIndex', 'indexOrganization', 'readOnly', 'rowMovement', 'physical', 'compression', 'external'] as const;

type CarriedAttributes = Pick<TableMeta, typeof CARRIED_ATTRIBUTES[number]>;

const carriedAttributesOf = (meta: TableMeta): CarriedAttributes =>
  Object.fromEntries(CARRIED_ATTRIBUTES.filter(name => meta[name] !== undefined).map(name => [name, meta[name]]));

export const isPartOfTable = (constraint: ConstraintMeta, table: CarriedAttributes): boolean =>
  constraint.type === 'NOT_NULL' || constraint.type === 'PRIMARY_KEY' && table.organizationIndex === true;

export interface DumpTableEntry {
  schema: string;
  name: string;
  columns: TableMeta['columns'];
  constraints: TableMeta['constraints'];
  tablespace?: string;
  cluster?: TableMeta['cluster'];
  partitioning?: DumpPartitioning;
  indexes?: IndexMeta[];
  rows: DumpCell[][];
  attributes?: CarriedAttributes;
  nested?: { readonly columns: NonNullable<TableMeta['nestedColumns']>; readonly tables: NestedStorageTable[] };
  definition?: TableDefinition;
}

export interface TableDefinition {
  table: string;
  indexes: { name: string; statement: string }[];
  constraints: { name: string; statement: string }[];
  statistics: UnloadedStatistics | null;
  paths: ObjectPath[];
  segmentBytes: number;
  partitions?: string[];
}

export interface DumpUserEntry {
  name: string;
  password?: string;
  defaultTablespace: string;
  temporaryTablespace: string;
  profile: string;
  sysPrivileges: string[];
  roles?: { role: string; adminOption: boolean }[];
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
  objects?: DumpObject[];
  source?: { databaseName: string; scn: number };
  sealed?: SealedPart;
}

export interface TransferFilters {
  content?: 'ALL' | 'DATA_ONLY' | 'METADATA_ONLY';
  include?: readonly ObjectFilter[];
  exclude?: readonly ObjectFilter[];
  query?: TableQuery | null;
}

export function admittedBy(filters: TransferFilters, path: string, name: string, baseName: string): boolean {
  if (filters.content === 'DATA_ONLY' && path !== 'TABLE/TABLE_DATA') return false;
  if (filters.content === 'METADATA_ONLY' && path === 'TABLE/TABLE_DATA') return false;
  if ((filters.include?.length ?? 0) > 0 && !filters.include!.some(filter => filterMatches(filter, path, name, baseName))) return false;
  return !(filters.exclude ?? []).some(filter => filterMatches(filter, path, name, baseName));
}

export interface ExportOptions extends TransferFilters {
  schemas?: string[];
  tables?: string[];
  full?: boolean;
  definitions?: boolean;
  users?: boolean;
}

export type TableExistsAction = 'SKIP' | 'APPEND' | 'TRUNCATE' | 'REPLACE';

export interface ImportOptions extends TransferFilters {
  remapSchema?: { from: string; to: string };
  remapTables?: ReadonlyMap<string, string>;
  remapTablespaces?: ReadonlyMap<string, string>;
  tableExistsAction: TableExistsAction;
  createUsers?: boolean;
}

export interface TableDataObject {
  readonly schema: string;
  readonly table: string;
  readonly partition: string | null;
  readonly bytes: number;
  readonly rows: number;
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

  export(opts: ExportOptions): { dump: DataPumpDump } {
    const storage = this.db.storage;
    const mode: DataPumpDump['mode'] = opts.full ? 'FULL' : opts.tables ? 'TABLE' : 'SCHEMA';
    const schemas = opts.full
      ? storage.getSchemas().filter(s => !EXCLUDED_SCHEMAS.has(s.toUpperCase()))
      : (opts.schemas ?? []).map(s => s.toUpperCase());
    const tableFilter = opts.tables?.map(t => t.toUpperCase());

    const entries: DumpTableEntry[] = [];
    const extractor = opts.definitions ? new DictionaryDdl(storage, this.db.catalog, this.db.instance.types) : null;
    const users = opts.tables || opts.users === false ? [] : schemas.filter(schema => this.db.catalog.userExists(schema)).map(schema => this.userEntryOf(schema));

    for (const schema of schemas) {
      for (const name of extractor === null ? storage.getTableNames(schema) : [...storage.getTableNames(schema)].sort()) {
        if (tableFilter && !tableFilter.some(t => t === name || t === `${schema}.${name}`)) continue;
        const meta = storage.getTableMeta(schema, name)!;
        if (meta.nestedIn !== undefined) continue;
        const admits = (path: ObjectPath, object = name): boolean => admittedBy(opts, path, object, name);
        const constraints = meta.constraints.filter(c => isPartOfTable(c, meta) || admits(c.type === 'FOREIGN_KEY' ? 'TABLE/CONSTRAINT/REF_CONSTRAINT' : 'TABLE/CONSTRAINT/CONSTRAINT', c.name));
        const lostKeys = new Set(meta.constraints.filter(c => !constraints.includes(c)).map(c => c.name));
        const keys = new Set(constraints.filter(c => c.type === 'PRIMARY_KEY' || c.type === 'UNIQUE').map(c => c.name));
        const indexes = storage.getIndexes(schema, name).filter(i => !lostKeys.has(i.name) && (keys.has(i.name) || i.iotTop === true || admits('TABLE/INDEX/INDEX', i.name)));
        const paths = extractor === null ? [] : pathsOfTable(admits, meta, constraints, indexes, keys);
        if (extractor !== null && paths.length === 0) continue;
        const rows = !admits('TABLE/TABLE_DATA') ? [] : this.rowsOf(schema, name, opts.query ?? null);
        entries.push({
          schema, name,
          columns: meta.columns,
          constraints,
          tablespace: meta.tablespace,
          cluster: meta.cluster,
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
          indexes: indexes.map(i => ({ ...i })),
          rows: rows.map(r => r.map(encodeCell)),
          ...(Object.keys(carriedAttributesOf(meta)).length === 0 ? {} : { attributes: carriedAttributesOf(meta) }),
          ...(meta.nestedColumns === undefined || meta.nestedColumns.length === 0 ? {} : { nested: { columns: meta.nestedColumns, tables: nestedStorageOf(storage, meta) } }),
          ...(extractor === null ? {} : {
            definition: {
              table: withByteSemantics(extractor.tableDdlWithoutKeys(schema, name) ?? ''),
              indexes: indexes.filter(i => !keys.has(i.name) && i.iotTop !== true).map(i => ({ name: i.name, statement: extractor.ddlOf('INDEX', i.name, schema) ?? '' })),
              constraints: constraints.filter(c => !isPartOfTable(c, meta)).map(c => ({ name: c.name, statement: extractor.constraintDdlOf(schema, name, c) ?? '' })),
              statistics: paths.includes('TABLE/STATISTICS/TABLE_STATISTICS') ? this.db.instance.statistics.unloadTableStatistics(schema, name) : null,
              paths,
              segmentBytes: this.segmentBytesOf(schema, name),
            },
          }),
        });
      }
    }

    return {
      dump: {
        format: 'ORACLE-SIM-DATAPUMP',
        version: 1,
        mode,
        exportedAt: hostNowDate().toISOString(),
        tables: entries,
        users: users.filter(user => admittedBy(opts, 'USER', user.name, user.name)),
        ...(extractor === null ? {} : {
          objects: this.objectsOf(opts, schemas, entries),
          source: { databaseName: this.db.instance.config.sid, scn: this.db.instance.getCurrentScn() },
        }),
      },
    };
  }

  private objectsOf(opts: ExportOptions, schemas: readonly string[], tables: readonly DumpTableEntry[]): DumpObject[] {
    const exported = new Set(tables.filter(t => t.definition?.paths.includes('TABLE/TABLE')).map(t => `${t.schema}.${t.name}`));
    return collectDumpObjects(this.db, new Set(schemas)).filter(object => {
      if (opts.tables && object.base?.type !== 'TABLE') return false;
      if (object.base?.type === 'TABLE' && !exported.has(`${object.owner}.${object.base.name}`) && (opts.tables || (opts.include?.length ?? 0) === 0)) return false;
      return admittedBy(opts, object.path, object.name, object.base?.name ?? object.name);
    });
  }

  /** Parse a dump file's content; null when it is not a valid dump. */
  static split(dump: DataPumpDump, files: number): DataPumpDump[] {
    return Array.from({ length: Math.max(1, files) }, (_, index) => ({
      ...dump,
      tables: dump.tables.filter((_table, position) => position % Math.max(1, files) === index),
      users: index === 0 ? dump.users : undefined,
      objects: index === 0 ? dump.objects : undefined,
    }));
  }

  static merge(dumps: readonly DataPumpDump[]): DataPumpDump {
    const [first, ...others] = dumps;
    return { ...first, tables: dumps.flatMap(d => d.tables), users: first.users ?? others.find(d => d.users)?.users, objects: first.objects ?? others.find(d => d.objects)?.objects };
  }

  static parse(content: string): DataPumpDump | null {
    try {
      const parsed = parseCells(content) as DataPumpDump;
      if (parsed && parsed.format === 'ORACLE-SIM-DATAPUMP' && Array.isArray(parsed.tables)) return parsed;
      return null;
    } catch {
      return null;
    }
  }

  import(dump: DataPumpDump, opts: ImportOptions, render?: DataObjectRenderer): ImportReport {
    return new DataPumpImport(this.db, dump, opts, render).run();
  }

  segmentBytesOf(owner: string, table: string, partition: string | null = null): number {
    const quoted = (text: string): string => `'${text.replace(/'/g, "''")}'`;
    const wanted = partition === null ? '' : ` AND partition_name = ${quoted(partition)}`;
    const result = this.db.executeSql(this.db.executorWithoutSession(), `SELECT NVL(SUM(bytes), 0) FROM dba_segments WHERE owner = ${quoted(owner)} AND segment_name = ${quoted(table)}${wanted}`);
    return Number(result.rows[0]?.[0] ?? 0);
  }

  private rowsOf(schema: string, name: string, query: TableQuery | null): StorageRow[] {
    if (query === null || (query.table !== null && query.table !== name && query.table !== `${schema}.${name}`)) {
      return this.db.storage.getRows(schema, name);
    }
    const executor = this.db.executorWithoutSession();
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
      roles: catalog.getRoleGrants().filter(g => g.grantee === schema).map(g => ({ role: g.role, adminOption: g.adminOption })),
      quotas: (engine?.quotas.getUserQuotas(schema) ?? []).filter(q => q.maxBytes !== 0).map(q => ({ tablespace: q.tablespace, maxBytes: q.maxBytes })),
    };
  }
}

function withByteSemantics(ddl: string): string {
  return ddl.replace(/^(\s*\(?\s*"[^"]+" (?:VARCHAR2|CHAR)\(\d+)\)/gm, '$1 BYTE)');
}

function pathsOfTable(admits: (path: ObjectPath, object?: string) => boolean, table: TableMeta, constraints: TableMeta['constraints'], indexes: readonly IndexMeta[], keys: ReadonlySet<string>): ObjectPath[] {
  const paths: ObjectPath[] = [];
  const add = (path: ObjectPath, present = true): void => { if (present && admits(path)) paths.push(path); };
  add('TABLE/TABLE_DATA', table.temporary !== true && table.external === undefined);
  add('TABLE/TABLE');
  if (indexes.some(i => !keys.has(i.name) && i.iotTop !== true)) paths.push('TABLE/INDEX/INDEX');
  if (constraints.some(c => !isPartOfTable(c, table) && c.type !== 'FOREIGN_KEY')) paths.push('TABLE/CONSTRAINT/CONSTRAINT');
  if (constraints.some(c => c.type === 'FOREIGN_KEY')) paths.push('TABLE/CONSTRAINT/REF_CONSTRAINT');
  add('TABLE/INDEX/STATISTICS/INDEX_STATISTICS', indexes.length > 0);
  add('TABLE/STATISTICS/TABLE_STATISTICS');
  return paths;
}

const DUMP_HEADER_BYTES = 4744;
const DUMP_COLUMN_BYTES = 423;

const NESTED_KEY_SAMPLE = '0'.repeat(16);

const SHORT_LENGTH_LIMIT = 250;

const unloadedLength = (length: number): number => length + (length > SHORT_LENGTH_LIMIT ? 3 : 1);

function unloadedBytes(entry: DumpTableEntry, rows: readonly DumpCell[][]): number {
  if (rows.length === 0) return 0;
  const dates = entry.columns.map(column => column.dataType.baseType === 'DATE');
  const values = rows.reduce((sum, row) => sum + row.reduce<number>((inner, cell, index) => inner + unloadedLength(storedValueLength(decodeCell(cell), dates[index])), 2), 0);
  return DUMP_HEADER_BYTES + DUMP_COLUMN_BYTES * entry.columns.length + values;
}

function nestedDataObjects(entry: DumpTableEntry): TableDataObject[] {
  return (entry.nested?.columns ?? []).map(({ item, storageTable }) => {
    const [column, ...attributes] = itemPath(item);
    const at = entry.columns.findIndex(candidate => candidate.name === column);
    const elements = entry.rows.flatMap(row => asTypeInstance(valueAt(decodeCell(row[at]), attributes))?.values ?? []) as CellValue[];
    const rows = elements.map(element => [...(asTypeInstance(element)?.values ?? [element]) as DumpCell[], NESTED_KEY_SAMPLE]);
    const { columns } = entry.nested!.tables.find(({ meta }) => meta.name === storageTable)!.meta;
    return { schema: entry.schema, table: storageTable, partition: null, bytes: unloadedBytes({ ...entry, columns }, rows), rows: elements.length };
  }).reverse();
}

export function tableDataObjects(entry: DumpTableEntry): TableDataObject[] {
  const whole = { schema: entry.schema, table: entry.name };
  if (entry.attributes?.temporary === true || entry.attributes?.external !== undefined) return [];
  if (!entry.partitioning) return [{ ...whole, partition: null, bytes: unloadedBytes(entry, entry.rows), rows: entry.rows.length }, ...nestedDataObjects(entry)];
  const meta = { ...entry, rowCount: 0, partitioning: partitioningOf(entry) } as TableMeta;
  const rowsOf = new Map<number, DumpCell[][]>();
  for (const row of entry.rows) {
    const position = locatePartition(meta, row.map(decodeCell));
    rowsOf.set(position, [...(rowsOf.get(position) ?? []), row]);
  }
  return entry.partitioning.partitions.map((partition, position) => {
    const rows = rowsOf.get(position) ?? [];
    return { ...whole, partition: partition.name, bytes: unloadedBytes(entry, rows), rows: rows.length };
  });
}

export function isSelectedPartition(entry: DumpTableEntry, partition: string | null): boolean {
  const selected = entry.definition?.partitions;
  return selected === undefined || partition === null || selected.includes(partition);
}

const SMALLEST_SEGMENT_BYTES = 65536;

function estimatedBytes(entry: DumpTableEntry): number {
  return Math.max(SMALLEST_SEGMENT_BYTES, entry.definition?.segmentBytes ?? 0);
}

export function inTransferOrder(tables: readonly DumpTableEntry[]): DumpTableEntry[] {
  return [...tables].sort((a, b) => estimatedBytes(b) - estimatedBytes(a) || a.name.localeCompare(b.name));
}

export function partitioningOf(entry: DumpTableEntry): TableMeta['partitioning'] {
  const partitioning = entry.partitioning;
  return partitioning ? {
    type: partitioning.type,
    columns: partitioning.columns,
    interval: partitioning.interval,
    hashPartitionCount: partitioning.hashPartitionCount,
    partitions: partitioning.partitions.map(p => ({
      name: p.name, highValue: p.highValue, tablespace: p.tablespace, interval: p.interval,
      bounds: p.bounds.map(b => (b === '$MAXVALUE' ? { kind: 'MAXVALUE' as const } : b === '$DEFAULT' ? { kind: 'DEFAULT' as const } : decodeCell(b))),
    })),
  } : undefined;
}

export function encodeCell(v: CellValue): DumpCell {
  if (v instanceof Date) return { $date: v.toISOString() };
  return v as DumpCell;
}

export function decodeCell(v: DumpCell): CellValue {
  if (v !== null && typeof v === 'object' && '$date' in v) return new WallDate(v.$date);
  return v as CellValue;
}
