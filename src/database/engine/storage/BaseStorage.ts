import type { OccupiedTable, SessionTables, TableData } from './SessionTables';
import { carrySerial, forgetNumbering, keepNumbering, numberStoredRows, renumber, restartNumbering } from './RowIdentity';
/**
 * BaseStorage — Abstract in-memory storage layer for a SQL database.
 *
 * Manages tables, rows, indexes, and sequences in memory.
 * Subclasses add dialect-specific storage features (tablespaces, segments).
 */

import type { ColumnDataType } from '../catalog/DataType';
import { RowIndexCache, type IndexValueSemantics, type IndexRuntimeStats } from './RowIndexCache';
import { OracleError } from '../types/DatabaseError';

// ── Row representation ──────────────────────────────────────────────

/** Values are stored as JS primitives. NULL is represented as null. */
export type CellValue = string | number | boolean | null | Date;

/** A row is an array of cell values, ordered by column index. */
export type StorageRow = CellValue[];

export interface DeleteScan {
  readonly source: StorageRow[];
  readonly positions: readonly number[] | null;
  readonly limit: number;
  next: number;
  readonly removedAt: number[];
  readonly removed: StorageRow[];
}

export interface UpdateScan {
  readonly source: StorageRow[];
  readonly positions: readonly number[] | null;
  at: number;
  readonly limit: number;
  next: number;
  count: number;
}

export interface RowCandidates {
  readonly source: StorageRow[];
  readonly positions: readonly number[];
}

const FEW_POSITIONS = 32;

function positionsWithin(rows: StorageRow[], candidates: RowCandidates | null): readonly number[] | null {
  return candidates?.source === rows ? candidates.positions : null;
}

function withoutPositions(rows: readonly StorageRow[], ascending: readonly number[]): StorageRow[] {
  if (ascending.length <= FEW_POSITIONS) {
    const kept = rows.slice();
    for (let i = ascending.length - 1; i >= 0; i--) kept.splice(ascending[i], 1);
    return kept;
  }
  let next = 0;
  return rows.filter((_, at) => {
    if (at !== ascending[next]) return true;
    next++;
    return false;
  });
}

function scanConflict(): OracleError {
  return new OracleError(8177, "can't serialize access for this transaction");
}

/**
 * Row-level change listener for transactional undo. The active session's
 * TransactionManager registers itself around each statement it executes,
 * so every mutation is attributed to the transaction that made it —
 * which is what lets ROLLBACK revert only its own rows while other
 * sessions keep theirs.
 */
export interface UndoSink {
  recordInsert(schema: string, tableName: string, row: StorageRow): void;
  recordDelete(schema: string, tableName: string, row: StorageRow): void;
  recordUpdate(schema: string, tableName: string, before: StorageRow, after: StorageRow): void;
}

// ── Table metadata ──────────────────────────────────────────────────

export interface ColumnMeta {
  name: string;
  dataType: ColumnDataType;
  ordinalPosition: number;
  defaultValue?: CellValue;
  /** Parsed DEFAULT expression (AST), evaluated per-row for omitted columns
   *  on INSERT. Typed loosely to avoid a parser→storage dependency. */
  defaultExpr?: object;
  defaultText?: string;
  /**
   * Colonne d'identité (`GENERATED … AS IDENTITY`). Une identité n'est
   * pas un compteur de plus : Oracle la sert depuis une **séquence**
   * qu'il crée à côté de la table, et c'est celle-là que `sequence`
   * nomme ici. `always` dit si fournir la valeur soi-même est une
   * erreur (ORA-32795) ou simplement une valeur qui l'emporte.
   */
  identity?: { always: boolean; onNull?: boolean; sequence: string };
  defaultOnNull?: boolean;
  invisible?: boolean;
  virtual?: { expr: object; text: string };
  lobStorage?: import('../parser/ASTNode').LobStorageOptions;
  encryption?: ColumnEncryption;
}

export interface ColumnEncryption {
  readonly algorithm: string;
  readonly salt: boolean;
  readonly integrity: string;
}

export interface EncryptionKeyRecord {
  readonly algorithm: string;
  readonly masterKeyId: string;
  readonly wrapped: string;
}

export interface ConstraintMeta {
  name: string;
  type: 'PRIMARY_KEY' | 'UNIQUE' | 'FOREIGN_KEY' | 'CHECK' | 'NOT_NULL';
  columns: string[];
  refTable?: string;
  refColumns?: string[];
  checkExpression?: string;
  onDelete?: 'CASCADE' | 'SET_NULL';
  deferrable?: boolean;
  initiallyDeferred?: boolean;
  enabled?: boolean;
  validated?: boolean;
  rely?: boolean;
  generated?: boolean;
  indexName?: string;
  indexOwner?: string;
  indexReused?: boolean;
  lastChange?: Date;
}

export const isValidated = (constraint: ConstraintMeta): boolean => constraint.validated ?? constraint.enabled !== false;

export const forbidsChanges = (constraint: ConstraintMeta): boolean => constraint.enabled === false && isValidated(constraint);

export function indexOwnerOf(index: IndexMeta, tableSchema: string): string {
  return index.owner ?? tableSchema.toUpperCase();
}

export function indexedTableSchemaOf(index: IndexMeta, owner: string): string {
  return index.tableSchema ?? owner.toUpperCase();
}

export interface HeldExtent {
  readonly blocks: number;
  readonly file?: string;
}

export interface IndexPartitionState {
  heldExtents?: readonly HeldExtent[];
  name?: string;
  tablespace?: string;
  unusable: boolean;
  subpartitions?: Record<string, boolean>;
}

export interface ClusterMeta {
  schema: string;
  name: string;
  columns: { name: string; dataType: ColumnMeta['dataType']; sort?: boolean }[];
  tablespace: string;
  size?: number;
  hashKeys?: number;
  hashExpression?: string;
  singleTable?: boolean;
  physical?: import('../parser/ASTNode').PhysicalAttributes;
  heldExtents?: readonly HeldExtent[];
}

export interface TableCluster {
  schema: string;
  name: string;
  columns: string[];
}

export interface IndexMeta {
  nestedKey?: boolean;
  onCluster?: boolean;
  computedAtBuild?: boolean;
  builtOverRows?: number;
  heldExtents?: readonly HeldExtent[];
  owner?: string;
  tableSchema?: string;
  name: string;
  tableName: string;
  columns: string[];
  unique: boolean;
  bitmap?: boolean;
  expressions?: (string | null)[];
  descending?: boolean[];
  visible?: boolean;
  reverse?: boolean;
  compressPrefix?: number;
  logging?: boolean;
  pctFree?: number;
  initTrans?: number;
  maxTrans?: number;
  parallel?: number;
  unusable?: boolean;
  local?: boolean;
  partitionStates?: Record<string, IndexPartitionState>;
  iotTop?: boolean;
  /** Tablespace the index lives in (defaults to the owning table's TS). */
  tablespace?: string;
}

export class SequenceExhausted extends Error {
  constructor(readonly sequenceName: string, readonly descending = false) { super(`Sequence ${sequenceName} exceeded MAXVALUE`); }
}

export interface SequenceMeta {
  name: string;
  currentValue: number;
  startWith?: number;
  issued?: number;
  cacheFlushedAt?: { lastNumber: number; issued: number };
  incrementBy: number;
  minValue: number;
  maxValue: number;
  cache: number;
  cycle: boolean;
  order?: boolean;
  keep?: boolean;
}

export interface NestedColumnStorage {
  readonly item: string;
  readonly storageTable: string;
  readonly typeOwner: string;
  readonly typeName: string;
  readonly locator?: boolean;
  readonly keyName: string;
}

export interface TableMeta {
  heldExtents?: readonly HeldExtent[];
  schema: string;
  name: string;
  columns: ColumnMeta[];
  constraints: ConstraintMeta[];
  tablespace?: string;
  cluster?: TableCluster;
  temporary?: boolean;
  onCommit?: 'DELETE_ROWS' | 'PRESERVE_ROWS';
  privateDefinition?: 'DROP' | 'PRESERVE';
  external?: import('../../oracle/external/ExternalDefinition').ExternalDefinition;
  organizationIndex?: boolean;
  indexOrganization?: import('../parser/ASTNode').IndexOrganizationOptions;
  readOnly?: boolean;
  nestedColumns?: readonly NestedColumnStorage[];
  lateItems?: readonly { readonly item: string; readonly after: number }[];
  nestedIn?: string;
  elementType?: string;
  encryptionKey?: EncryptionKeyRecord;
  rowCount: number;
  peakRowCount?: number;
  directlyLoadedRows?: number;
  segmentCreated?: boolean;
  rowMovement?: boolean;
  physical?: import('../parser/ASTNode').PhysicalAttributes;
  rowLengthSamples?: number;
  rowLengthTotal?: number;
  /** Partitioning configuration, populated by CREATE TABLE … PARTITION BY. */
  partitioning?: PartitioningMeta;
  /** Compression state mutated by ALTER TABLE … MOVE COMPRESS / NOCOMPRESS. */
  compression?: { enabled: boolean; for?: string };
  /** Columns marked unused (ALTER TABLE ... SET UNUSED) and not yet dropped. */
  unusedColumns?: number;
  unusedColumnDefinitions?: import('../../oracle/UnusedColumns').UnusedColumnDefinition[];
}

export interface PartitioningMeta {
  /** Partitioning strategy. */
  type: 'RANGE' | 'LIST' | 'HASH' | 'REFERENCE' | 'SYSTEM' | 'COMPOSITE';
  /** Columns the partitioning key is built from. */
  columns: string[];
  /** Whether INTERVAL partitioning was specified. */
  interval?: string;
  hashPartitionCount?: number;
  /** Concrete partitions defined at CREATE time (RANGE / LIST). */
  partitions: PartitionMeta[];
  subpartitioning?: SubpartitioningMeta;
}

export interface SubpartitioningMeta {
  type: 'RANGE' | 'LIST' | 'HASH';
  columns: string[];
  count: number;
  template?: PartitionMeta[];
}

export type PartitionBound = CellValue | { kind: 'MAXVALUE' } | { kind: 'DEFAULT' };

export interface PartitionMeta {
  heldExtents?: readonly HeldExtent[];
  name: string;
  /** Verbatim VALUES LESS THAN / VALUES (…) clause (kept as text). */
  highValue?: string;
  bounds?: PartitionBound[];
  interval?: boolean;
  segmentCreated?: boolean;
  tablespace?: string;
  subpartitions?: PartitionMeta[];
  requestedSubpartitions?: number;
}

export interface TriggerMeta {
  schema: string;
  name: string;
  timing: 'BEFORE' | 'AFTER' | 'INSTEAD OF';
  events: Array<'INSERT' | 'UPDATE' | 'DELETE'>;
  tableName: string;
  tableSchema: string;
  forEachRow: boolean;
  whenCondition?: string;
  timingPoints?: string[];
  referencing?: { newName: string; oldName: string };
  updateColumns?: string[];
  body: string;
  sourceText?: string;
  enabled: boolean;
  valid?: boolean;
  description?: string;
  follows?: string[];
  callsRoutine?: boolean;
  columnUsage?: readonly TriggerColumnUsage[];
}

export interface TriggerColumnUsage {
  readonly column: string;
  readonly listed: boolean;
  readonly usage: string;
}

export interface ViewMeta {
  schema: string;
  name: string;
  columns?: string[];
  columnTypes?: ColumnDataType[];
  queryText: string;
  /** Parsed SELECT behind the view; typed loosely to avoid a parser->storage dependency. */
  queryAST?: object;
  withCheckOption?: boolean;
  withReadOnly?: boolean;
  constraintName?: string;
  constraints?: ConstraintMeta[];
  sourceText?: string;
  noneditionable?: boolean;
  columnNullable?: boolean[];
}

export interface SynonymMeta {
  owner: string;
  name: string;
  tableOwner: string | null;
  tableName: string;
  dbLink?: string;
  isPublic: boolean;
  invalidWhenTargetGone?: boolean;
}

// ── Abstract Storage ────────────────────────────────────────────────

export abstract class BaseStorage {
  protected tables: Map<string, Map<string, TableData>> = new Map();
  private readonly sessions = new Set<SessionTables>();
  private session: SessionTables | null = null;
  protected static epochSource = 1;
  /** Active row-change listener for transactional undo (see UndoSink). */
  private undoSink: UndoSink | null = null;
  private readonly rowIndexes = new RowIndexCache(this.indexValueSemantics());
  /** Schema → Sequence name → Sequence state */
  protected sequences: Map<string, Map<string, SequenceMeta>> = new Map();
  protected clusters: Map<string, Map<string, ClusterMeta>> = new Map();
  /** Schema → Index name → Index meta */
  protected indexes: Map<string, Map<string, IndexMeta>> = new Map();
  /** Schema → View name → View meta */
  protected views: Map<string, Map<string, ViewMeta>> = new Map();
  /** Schema → Trigger name → Trigger meta */
  protected triggers: Map<string, Map<string, TriggerMeta>> = new Map();
  /** Synonyms (public + private) */
  protected synonyms: Map<string, SynonymMeta> = new Map();

  protected indexValueSemantics(): IndexValueSemantics {
    return {};
  }

  // ── Schema management ────────────────────────────────────────────

  ensureSchema(schema: string): void {
    const s = schema.toUpperCase();
    if (!this.tables.has(s)) this.tables.set(s, new Map());
    if (!this.sequences.has(s)) this.sequences.set(s, new Map());
    if (!this.indexes.has(s)) this.indexes.set(s, new Map());
    if (!this.views.has(s)) this.views.set(s, new Map());
    if (!this.triggers.has(s)) this.triggers.set(s, new Map());
  }

  getSchemas(): string[] {
    return Array.from(this.tables.keys());
  }

  // ── Table operations ─────────────────────────────────────────────

  forgetSessionTables(): void {
    this.sessions.clear();
  }

  closeSession(sid: number): void {
    this.temporaryRowsLeaving();
    for (const open of this.sessions) if (open.sid() === sid) this.sessions.delete(open);
  }

  withinSession<T>(session: SessionTables, run: () => T): T {
    const outer = this.session;
    this.session = session;
    try {
      return run();
    } finally {
      this.session = outer;
    }
  }

  protected temporaryRowsLeaving(): void {}

  temporaryTablesInUse(): (OccupiedTable & { readonly sid: number })[] {
    return [...this.sessions].flatMap(session => session.occupied().map(table => ({ sid: session.sid(), ...table })));
  }

  usedByAnySession(meta: TableMeta): boolean {
    return [...this.sessions].some(session => session.isUsing(meta));
  }

  privateTablesOfSessions(): { readonly sid: number; readonly meta: TableMeta }[] {
    return [...this.sessions].flatMap(session => session.privateTables().map(meta => ({ sid: session.sid(), meta })));
  }

  createTable(meta: TableMeta): void {
    const schema = meta.schema.toUpperCase();
    const name = meta.name.toUpperCase();
    if (meta.privateDefinition !== undefined && this.session !== null) {
      this.keepTrackOf(this.session);
      this.session.define({ ...meta, schema, name }, BaseStorage.epochSource++);
      return;
    }
    this.ensureSchema(schema);
    const schemaTables = this.tables.get(schema)!;
    if (schemaTables.has(name)) {
      throw new Error(`Table ${schema}.${name} already exists`);
    }
    schemaTables.set(name, { meta: { ...meta, schema, name }, rows: [], epoch: BaseStorage.epochSource++ });
  }

  dropTable(schema: string, name: string): void {
    const s = schema.toUpperCase();
    const n = name.toUpperCase();
    if (this.session?.definitionOf(s, n) !== undefined) {
      this.session.undefine(s, n);
      this.rowIndexes.forgetTable(`${s}.${n}`);
      return;
    }
    const schemaTables = this.tables.get(s);
    if (!schemaTables?.has(n)) throw new Error(`Table ${s}.${n} does not exist`);
    const nested = schemaTables.get(n)!.meta.nestedColumns ?? [];
    for (const session of [...this.sessions, this.session]) session?.release(schemaTables.get(n)!.meta);
    schemaTables.delete(n);
    this.rowIndexes.forgetTable(`${s}.${n}`);
    for (const { storageTable, keyName } of nested) {
      if (schemaTables.has(storageTable)) this.dropTable(s, storageTable);
      this.dropIndex(s, keyName);
    }
    for (const schemaTriggers of this.triggers.values()) {
      for (const [triggerName, trigger] of schemaTriggers) {
        if (trigger.tableSchema.toUpperCase() === s && trigger.tableName.toUpperCase() === n) schemaTriggers.delete(triggerName);
      }
    }
    // Drop associated indexes
    for (const index of this.getIndexes(s, n)) this.dropIndex(indexOwnerOf(index, s), index.name);
  }

  renameTable(schema: string, oldName: string, newName: string): void {
    const s = schema.toUpperCase();
    const from = oldName.toUpperCase();
    const to = newName.toUpperCase();
    const schemaTables = this.tables.get(s);
    const data = schemaTables?.get(from);
    if (!schemaTables || !data) throw new Error(`Table ${s}.${from} does not exist`);
    schemaTables.delete(from);
    data.meta.name = to;
    schemaTables.set(to, data);
    this.rowIndexes.forgetTable(`${s}.${from}`);
    for (const idx of this.getIndexes(s, from)) idx.tableName = to;
    for (const other of this.tables.values()) {
      for (const table of other.values()) {
        for (const constraint of table.meta.constraints) if (constraint.refTable?.toUpperCase() === from) constraint.refTable = to;
      }
    }
  }

  tableExists(schema: string, name: string): boolean {
    return this.sharedOrPrivate(schema, name) !== undefined;
  }

  getTableMeta(schema: string, name: string): TableMeta | undefined {
    return this.sharedOrPrivate(schema, name)?.meta;
  }

  getTableNames(schema: string): string[] {
    return Array.from(this.tables.get(schema.toUpperCase())?.keys() ?? []);
  }

  getAllTables(): TableMeta[] {
    const result: TableMeta[] = [];
    for (const schemaTables of this.tables.values()) {
      for (const { meta } of schemaTables.values()) result.push(meta);
    }
    return result;
  }

  // ── Row operations ───────────────────────────────────────────────

  /**
   * Install the undo listener for subsequent row mutations and return
   * the previous one so callers can scope it (set around a statement,
   * restore in a finally).
   */
  setUndoSink(sink: UndoSink | null): UndoSink | null {
    const prev = this.undoSink;
    this.undoSink = sink;
    return prev;
  }

  private static syncRowCount(meta: TableMeta, rowCount: number): void {
    if (meta.temporary === true) return;
    meta.rowCount = rowCount;
    meta.peakRowCount = Math.max(meta.peakRowCount ?? 0, rowCount);
  }

  insertRow(schema: string, tableName: string, row: StorageRow): void {
    const table = this.getTableData(schema, tableName);
    table.rows.push(row);
    BaseStorage.syncRowCount(table.meta, table.rows.length);
    this.noteOccupied(table.meta);
    this.undoSink?.recordInsert(schema, tableName, row);
  }

  insertRows(schema: string, tableName: string, rows: StorageRow[]): number {
    const table = this.getTableData(schema, tableName);
    for (const row of rows) table.rows.push(row);
    BaseStorage.syncRowCount(table.meta, table.rows.length);
    if (rows.length > 0) this.noteOccupied(table.meta);
    if (this.undoSink) {
      for (const row of rows) this.undoSink.recordInsert(schema, tableName, row);
    }
    return rows.length;
  }

  getRows(schema: string, tableName: string): StorageRow[] {
    return this.getTableData(schema, tableName).rows;
  }

  deleteRows(schema: string, tableName: string, predicate: (row: StorageRow) => boolean): number {
    const scan = this.beginDeleteScan(schema, tableName);
    this.advanceDeleteScan(scan, predicate, () => false);
    return this.finishDeleteScan(schema, tableName, scan);
  }

  beginDeleteScan(schema: string, tableName: string, candidates: RowCandidates | null = null): DeleteScan {
    const { rows } = this.getTableData(schema, tableName);
    const positions = positionsWithin(rows, candidates);
    return { source: rows, positions, limit: positions?.length ?? rows.length, next: 0, removedAt: [], removed: [] };
  }

  advanceDeleteScan(
    scan: DeleteScan, predicate: (row: StorageRow) => boolean, stop: () => boolean,
  ): boolean {
    const { source, positions } = scan;
    while (scan.next < scan.limit) {
      if ((scan.next & 255) === 255 && stop()) return false;
      const at = positions === null ? scan.next : positions[scan.next];
      scan.next++;
      if (!predicate(source[at])) continue;
      scan.removed.push(source[at]);
      scan.removedAt.push(at);
    }
    return true;
  }

  finishDeleteScan(schema: string, tableName: string, scan: DeleteScan): number {
    const table = this.getTableData(schema, tableName);
    const { source, removed, removedAt } = scan;
    if (table.rows !== source) throw scanConflict();
    if (removed.length === 0) return 0;
    if (this.undoSink) numberStoredRows(table.meta, source);
    table.rows = withoutPositions(source, removedAt);
    keepNumbering(source, table.rows);
    BaseStorage.syncRowCount(table.meta, table.rows.length);
    const fromEpoch = table.epoch;
    table.epoch = BaseStorage.epochSource++;
    this.rowIndexes.rowsRemoved(`${schema.toUpperCase()}.${tableName.toUpperCase()}`, fromEpoch, table.epoch, removedAt, removed);
    if (this.undoSink) for (const row of removed) this.undoSink.recordDelete(schema, tableName, row);
    return removed.length;
  }

  updateRows(schema: string, tableName: string, predicate: (row: StorageRow) => boolean, updater: (row: StorageRow) => StorageRow): number {
    const scan = this.beginUpdateScan(schema, tableName);
    this.advanceUpdateScan(schema, tableName, scan, predicate, updater, () => false);
    return scan.count;
  }

  beginUpdateScan(schema: string, tableName: string, candidates: RowCandidates | null = null): UpdateScan {
    const { rows } = this.getTableData(schema, tableName);
    const positions = positionsWithin(rows, candidates);
    return { source: rows, positions, limit: positions?.length ?? rows.length, next: 0, at: 0, count: 0 };
  }

  advanceUpdateScan(
    schema: string, tableName: string, scan: UpdateScan,
    predicate: (row: StorageRow) => boolean, updater: (row: StorageRow) => StorageRow | null,
    stop: () => boolean,
  ): boolean {
    const table = this.getTableData(schema, tableName);
    if (table.rows !== scan.source) throw scanConflict();
    while (scan.next < scan.limit) {
      if ((scan.next & 255) === 255 && stop()) return false;
      const i = scan.positions === null ? scan.next : scan.positions[scan.next];
      scan.next++;
      scan.at = i;
      if (predicate(table.rows[i])) {
        const before = table.rows[i];
        const after = updater(before);
        if (after === null) continue;
        table.rows[i] = after;
        carrySerial(before, table.rows[i]);
        const fromEpoch = table.epoch;
        table.epoch = BaseStorage.epochSource++;
        this.rowIndexes.rowReplaced(`${schema.toUpperCase()}.${tableName.toUpperCase()}`, fromEpoch, table.epoch, i, before, table.rows[i]);
        this.undoSink?.recordUpdate(schema, tableName, before, table.rows[i]);
        scan.count++;
      }
    }
    return true;
  }

  rewriteRows(schema: string, tableName: string, apply: (rows: StorageRow[]) => void): void {
    const table = this.getTableData(schema, tableName);
    forgetNumbering(table.rows);
    apply(table.rows);
    BaseStorage.syncRowCount(table.meta, table.rows.length);
    table.epoch = BaseStorage.epochSource++;
  }

  lowerHighWaterMark(schema: string, tableName: string): void {
    const table = this.getTableData(schema, tableName);
    table.meta.peakRowCount = table.rows.length;
    renumber(table.meta, table.rows);
    delete table.meta.heldExtents;
  }

  private noteOccupied(meta: TableMeta): void {
    if (meta.temporary !== true) { meta.segmentCreated = true; return; }
    if (this.session === null) return;
    this.keepTrackOf(this.session);
    this.session.markInUse(meta);
  }

  private keepTrackOf(session: SessionTables): void {
    if (session.sid() <= 0) return;
    this.sessions.add(session);
    session.beforeRelease ??= () => this.temporaryRowsLeaving();
  }

  truncateTable(schema: string, tableName: string): void {
    const table = this.getTableData(schema, tableName);
    if (table.meta.temporary === true) {
      this.session?.release(table.meta);
      table.rows = [];
      table.epoch = BaseStorage.epochSource++;
      return;
    }
    if (this.undoSink) {
      for (const row of table.rows) this.undoSink.recordDelete(schema, tableName, row);
    }
    table.rows = [];
    restartNumbering(table.meta);
    table.meta.rowCount = 0;
    table.meta.peakRowCount = 0;
    table.epoch = BaseStorage.epochSource++;
  }

  // ── Sequence operations ──────────────────────────────────────────

  createSequence(schema: string, seq: SequenceMeta): void {
    const s = schema.toUpperCase();
    this.ensureSchema(s);
    this.sequences.get(s)!.set(seq.name.toUpperCase(), seq);
  }

  nextVal(schema: string, seqName: string): number {
    const seq = this.sequences.get(schema.toUpperCase())?.get(seqName.toUpperCase());
    if (!seq) throw new Error(`Sequence ${schema}.${seqName} does not exist`);
    const candidate = seq.currentValue + seq.incrementBy;
    const exceeded = seq.incrementBy > 0 ? candidate > seq.maxValue : candidate < seq.minValue;
    if (exceeded) {
      if (!seq.cycle) throw new SequenceExhausted(seq.name, seq.incrementBy < 0);
      seq.currentValue = seq.incrementBy > 0 ? seq.minValue : seq.maxValue;
    } else {
      seq.currentValue = candidate;
    }
    seq.issued = (seq.issued ?? 0) + 1;
    return seq.currentValue;
  }

  currVal(schema: string, seqName: string): number {
    const seq = this.sequences.get(schema.toUpperCase())?.get(seqName.toUpperCase());
    if (!seq) throw new Error(`Sequence ${schema}.${seqName} does not exist`);
    return seq.currentValue;
  }

  renameSequence(schema: string, oldName: string, newName: string): void {
    const map = this.sequences.get(schema.toUpperCase());
    const sequence = map?.get(oldName.toUpperCase());
    if (!map || !sequence) return;
    map.delete(oldName.toUpperCase());
    sequence.name = newName.toUpperCase();
    map.set(sequence.name, sequence);
  }

  dropSequence(schema: string, seqName: string): void {
    this.sequences.get(schema.toUpperCase())?.delete(seqName.toUpperCase());
  }

  sequenceExists(schema: string, name: string): boolean {
    return this.sequences.get(schema.toUpperCase())?.has(name.toUpperCase()) ?? false;
  }

  getSequence(schema: string, name: string): SequenceMeta | undefined {
    return this.sequences.get(schema.toUpperCase())?.get(name.toUpperCase());
  }

  /** Flat list of every sequence with its owner schema — used by DBA_SEQUENCES. */
  getAllSequences(): { schema: string; sequence: SequenceMeta }[] {
    const out: { schema: string; sequence: SequenceMeta }[] = [];
    for (const [schema, byName] of this.sequences) {
      for (const seq of byName.values()) out.push({ schema, sequence: seq });
    }
    return out;
  }

  createCluster(cluster: ClusterMeta): void {
    this.ensureSchema(cluster.schema);
    const owned = this.clusters.get(cluster.schema) ?? new Map<string, ClusterMeta>();
    owned.set(cluster.name, cluster);
    this.clusters.set(cluster.schema, owned);
  }

  getCluster(schema: string, name: string): ClusterMeta | undefined {
    return this.clusters.get(schema.toUpperCase())?.get(name.toUpperCase());
  }

  getAllClusters(): ClusterMeta[] {
    return [...this.clusters.values()].flatMap(owned => [...owned.values()]);
  }

  tablesOfCluster(schema: string, name: string): TableMeta[] {
    return this.getAllTables().filter(table => table.cluster?.schema === schema && table.cluster.name === name);
  }

  clusterIndexOf(schema: string, name: string): { owner: string; index: IndexMeta } | undefined {
    for (const [owner, byName] of this.indexes) {
      for (const index of byName.values()) {
        if (index.onCluster && index.tableName === name && indexedTableSchemaOf(index, owner) === schema) return { owner, index };
      }
    }
    return undefined;
  }

  dropCluster(schema: string, name: string): void {
    const built = this.clusterIndexOf(schema, name);
    if (built !== undefined) this.dropIndex(built.owner, built.index.name);
    this.clusters.get(schema)?.delete(name);
  }

  // ── Index operations ─────────────────────────────────────────────

  private indexesAcrossSchemas = false;

  createIndex(schema: string, idx: IndexMeta): void {
    const s = schema.toUpperCase();
    this.ensureSchema(s);
    const { owner: _owner, tableSchema, ...definition } = idx;
    const home = indexedTableSchemaOf({ ...definition, tableSchema: tableSchema?.toUpperCase() }, s);
    if (home !== s) this.indexesAcrossSchemas = true;
    this.indexes.get(s)!.set(idx.name.toUpperCase(), {
      builtOverRows: this.getTableMeta(home, idx.tableName)?.rowCount ?? 0, ...definition, tableName: idx.tableName.toUpperCase(), ...(home === s ? {} : { owner: s, tableSchema: home }),
    });
  }

  renameIndex(schema: string, oldName: string, newName: string): void {
    const map = this.indexes.get(schema.toUpperCase());
    const index = map?.get(oldName.toUpperCase());
    if (!map || !index) return;
    map.delete(oldName.toUpperCase());
    index.name = newName.toUpperCase();
    map.set(index.name, index);
  }

  dropIndex(schema: string, name: string): void {
    this.indexes.get(schema.toUpperCase())?.delete(name.toUpperCase());
  }

  getIndexes(schema: string, tableName?: string): IndexMeta[] {
    const own = schema.toUpperCase();
    const owned = Array.from(this.indexes.get(own)?.values() ?? []);
    if (!tableName) return owned;
    const table = tableName.toUpperCase();
    const local = owned.filter(index => index.tableName === table && index.tableSchema === undefined && !index.onCluster);
    if (!this.indexesAcrossSchemas) return local;
    const elsewhere = Array.from(this.indexes.values()).flatMap(byName => Array.from(byName.values()))
      .filter(index => index.tableSchema === own && index.tableName === table && !index.onCluster);
    return [...local, ...elsewhere];
  }

  findRowsByKey(schema: string, tableName: string, columnOrdinals: number[], values: CellValue[]): StorageRow[] | null {
    const found = this.findCandidatesByKey(schema, tableName, columnOrdinals, values);
    return found === null ? null : found.positions.map(position => found.source[position]);
  }

  findCandidatesByKey(schema: string, tableName: string, columnOrdinals: number[], values: CellValue[]): RowCandidates | null {
    const table = this.locate(schema, tableName);
    if (!table) return null;
    const positions = this.rowIndexes.probePositions(
      `${schema.toUpperCase()}.${tableName.toUpperCase()}`,
      table.epoch, table.rows, columnOrdinals, values,
    );
    return positions === null ? null : { source: table.rows, positions: [...positions] };
  }

  getIndexRuntimeStats(): Readonly<IndexRuntimeStats> {
    return this.rowIndexes.getStats();
  }

  // ── Column alteration ────────────────────────────────────────────

  addColumn(schema: string, tableName: string, col: ColumnMeta): void {
    const table = this.getTableData(schema, tableName);
    table.meta.columns.push(col);
    this.replaceEachRow(schema, tableName, row => [...row, col.defaultValue ?? null]);
  }

  replaceEachRow(schema: string, tableName: string, changed: (row: StorageRow) => StorageRow): void {
    const table = this.getTableData(schema, tableName);
    table.rows.forEach((row, at) => {
      const replacement = changed(row);
      if (replacement === row) return;
      carrySerial(row, replacement);
      table.rows[at] = replacement;
    });
    table.epoch = BaseStorage.epochSource++;
  }

  dropColumn(schema: string, tableName: string, columnName: string): void {
    const table = this.getTableData(schema, tableName);
    const colIdx = table.meta.columns.findIndex(c => c.name.toUpperCase() === columnName.toUpperCase());
    if (colIdx < 0) throw new Error(`Column ${columnName} not found in ${tableName}`);
    table.meta.columns.splice(colIdx, 1);
    this.replaceEachRow(schema, tableName, row => row.filter((_, at) => at !== colIdx));
    // Re-index ordinal positions
    table.meta.columns.forEach((c, i) => c.ordinalPosition = i);
  }

  // ── View operations ─────────────────────────────────────────────

  createView(meta: ViewMeta): void {
    const schema = meta.schema.toUpperCase();
    const name = meta.name.toUpperCase();
    this.ensureSchema(schema);
    this.views.get(schema)!.set(name, { ...meta, schema, name });
  }

  dropView(schema: string, name: string): void {
    const s = schema.toUpperCase();
    const n = name.toUpperCase();
    const schemaViews = this.views.get(s);
    if (!schemaViews?.has(n)) throw new Error(`View ${s}.${n} does not exist`);
    schemaViews.delete(n);
  }

  viewExists(schema: string, name: string): boolean {
    return this.views.get(schema.toUpperCase())?.has(name.toUpperCase()) ?? false;
  }

  getViewMeta(schema: string, name: string): ViewMeta | undefined {
    return this.views.get(schema.toUpperCase())?.get(name.toUpperCase());
  }

  getAllViews(): ViewMeta[] {
    const result: ViewMeta[] = [];
    for (const schemaViews of this.views.values()) {
      for (const view of schemaViews.values()) result.push(view);
    }
    return result;
  }

  // ── Trigger operations ──────────────────────────────────────────

  createTrigger(meta: TriggerMeta): void {
    const schema = meta.schema.toUpperCase();
    const name = meta.name.toUpperCase();
    this.ensureSchema(schema);
    this.triggers.get(schema)!.set(name, { ...meta, schema, name });
  }

  renameTrigger(schema: string, name: string, newName: string): void {
    const byName = this.triggers.get(schema.toUpperCase());
    const trigger = byName?.get(name.toUpperCase());
    if (!byName || !trigger) throw new Error(`Trigger ${schema}.${name} does not exist`);
    byName.delete(name.toUpperCase());
    trigger.name = newName.toUpperCase();
    byName.set(trigger.name, trigger);
  }

  dropTrigger(schema: string, name: string): void {
    const s = schema.toUpperCase();
    const n = name.toUpperCase();
    const schemaTriggers = this.triggers.get(s);
    if (!schemaTriggers?.has(n)) throw new Error(`Trigger ${s}.${n} does not exist`);
    schemaTriggers.delete(n);
  }

  getTriggersForTable(schema: string, tableName: string): TriggerMeta[] {
    const s = schema.toUpperCase();
    const t = tableName.toUpperCase();
    return this.getAllTriggers().filter(trigger => trigger.tableSchema.toUpperCase() === s && trigger.tableName.toUpperCase() === t && trigger.enabled);
  }

  getAllTriggers(): TriggerMeta[] {
    const result: TriggerMeta[] = [];
    for (const schemaTriggers of this.triggers.values()) {
      for (const trigger of schemaTriggers.values()) result.push(trigger);
    }
    return result;
  }

  // ── Synonym operations ──────────────────────────────────────────

  createSynonym(meta: SynonymMeta): void {
    const key = `${meta.owner.toUpperCase()}.${meta.name.toUpperCase()}`;
    this.synonyms.set(key, { ...meta, owner: meta.owner.toUpperCase(), name: meta.name.toUpperCase(), tableOwner: meta.tableOwner === null ? null : meta.tableOwner.toUpperCase(), tableName: meta.tableName.toUpperCase() });
  }

  dropSynonym(owner: string, name: string): void {
    const key = `${owner.toUpperCase()}.${name.toUpperCase()}`;
    if (!this.synonyms.has(key)) throw new Error(`Synonym ${owner}.${name} does not exist`);
    this.synonyms.delete(key);
  }

  getSynonym(owner: string, name: string): SynonymMeta | undefined {
    return this.synonyms.get(`${owner.toUpperCase()}.${name.toUpperCase()}`);
  }

  getAllSynonyms(): SynonymMeta[] {
    return Array.from(this.synonyms.values());
  }

  // ── Internals ────────────────────────────────────────────────────

  private sharedOrPrivate(schema: string, name: string): TableData | undefined {
    return this.session?.definitionOf(schema, name) ?? this.tables.get(schema.toUpperCase())?.get(name.toUpperCase());
  }

  private locate(schema: string, name: string): TableData | undefined {
    const found = this.sharedOrPrivate(schema, name);
    if (found?.meta.temporary !== true || found.meta.privateDefinition !== undefined || this.session === null) return found;
    return this.session.dataOf(found.meta, () => BaseStorage.epochSource++);
  }

  protected getTableData(schema: string, tableName: string): TableData {
    const table = this.locate(schema, tableName);
    if (!table) throw new Error(`Table ${schema.toUpperCase()}.${tableName.toUpperCase()} does not exist`);
    return table;
  }
}
