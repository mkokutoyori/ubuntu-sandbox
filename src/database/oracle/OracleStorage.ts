/**
 * OracleStorage — Oracle-specific in-memory storage.
 *
 * Adds tablespace management, DUAL table, and Oracle data file tracking.
 */

import { replaceContents } from '@/lib/longLists';
import { TemporarySpace } from './storage/TemporarySpace';
import { parseCells } from './functions/TypeInstance';
import { createDataKey, rewrapDataKey, seal, unseal, type MasterKeyRing, type SealedData, type WrappedKey } from './security/TdeCipher';
import type { SegmentRedo } from './storage/RedoStream';
import { captureFields } from './triggers/memento';
import { forgetNumbering, restartNumbering } from '../engine/storage/RowIdentity';
import { OracleError } from '../engine/types/DatabaseError';
import { ORACLE_ERRORS, oracleError } from './OracleConfig';
import { oracleFailure } from './OracleFailure';
import {
  BaseStorage, indexOwnerOf, type TableMeta, type ColumnMeta, type CellValue, type StorageRow, type IndexMeta, type DeleteScan, type UpdateScan,
} from '../engine/storage/BaseStorage';
import type { IndexValueSemantics } from '../engine/storage/RowIndexCache';
import { oracleVarchar2 } from '../engine/catalog/DataType';
import { ORACLE_CONFIG } from './OracleConfig';
import type { UndoRecord } from './transaction/TransactionManager';
import { TransactionCoordinator, type UndoRecordsProvider } from './transaction/TransactionCoordinator';
import { rowsPerBlock, storedValueLength } from './storage/BlockModel';
import { averageRowLengthOf, estimateTablespaceUsedBytes } from './storage/SegmentCatalog';
import { BlockChangeLedger } from './storage/BlockChangeLedger';
import { fileHeaderBytes, parseSize, ROW_FOOTPRINT_BYTES, fileCeilingBytes } from './views/_fileSize';
import { implicitToDate } from './functions/valueUtils';
import { createSequenceMeta } from './sequences/SequenceRules';

const AUDIT_SESSION_SEQUENCE = 'AUDSES$';
const AUDIT_SESSION_MAX_VALUE = 2000000000;
const AUDIT_SESSION_CACHE = 10000;

export interface TablespaceCapacityResult {
  ok: boolean;
  shortfallBytes: number;
}

export interface FrozenCheckpoint {
  readonly scn: number;
  readonly timeMs: number;
}

export interface DatafileEntry {
  fileNo?: number;
  path: string;
  size: string;
  autoextend: boolean;
  maxSize?: string;
  nextSize?: string;
  offline?: boolean;
  unlisted?: boolean;
  needsRecovery?: boolean;
  restoredCheckpoint?: FrozenCheckpoint;
  frozenCheckpoint?: FrozenCheckpoint;
  creation?: FrozenCheckpoint;
  createdSize?: string;
  stopScn?: number;
  copyTag?: string;
  onlineBackup?: OnlineBackupMark;
  managed?: true;
}

export interface OnlineBackupMark {
  readonly active: boolean;
  readonly scn: number;
  readonly timeMs: number;
}

function resizeTo(file: DatafileEntry, size: string): void {
  file.createdSize ??= file.size;
  file.size = size;
}

export function autoextendIncrementBytes(file: DatafileEntry): number {
  return file.nextSize ? parseSize(file.nextSize) : DEFAULT_AUTOEXTEND_BYTES;
}

const DEFAULT_AUTOEXTEND_BYTES = 8 * 1024 * 1024;

export interface ListedDatafile {
  fileNo: number;
  path: string;
  sizeBytes: number;
  tablespace: string;
  readOnly: boolean;
  offline: boolean;
  inOnlineBackup?: boolean;
  needsRecovery?: boolean;
  frozenCheckpointScn?: number;
  frozenCheckpointTimeMs?: number;
  restoredCheckpointScn?: number;
  creation?: FrozenCheckpoint;
  copyTag?: string;
}

export interface NumberedDatafile {
  readonly fileNo: number;
  readonly relativeFileNo: number;
  readonly tablespace: TablespaceMeta;
  readonly entry: DatafileEntry;
}

const BIGFILE_RELATIVE_NUMBER = 1024;

export interface TablespaceMeta {
  name: string;
  number: number;
  type: 'PERMANENT' | 'TEMPORARY' | 'UNDO';
  status: 'ONLINE' | 'OFFLINE' | 'READ ONLY';
  datafiles: DatafileEntry[];
  blockSize: number;
  /** LOGGING / NOLOGGING — decides whether DML against the tablespace generates redo. */
  logging: boolean;
  /** FORCE LOGGING overrides the per-segment NOLOGGING hint. */
  forceLogging: boolean;
  /** EXTENT MANAGEMENT LOCAL is the only mode the simulator supports. */
  extentManagement: 'LOCAL' | 'DICTIONARY';
  /** SEGMENT SPACE MANAGEMENT AUTO | MANUAL. */
  segmentSpaceManagement: 'AUTO' | 'MANUAL';
  /** Either SYSTEM-allocated extents or UNIFORM SIZE n. */
  allocationType: 'SYSTEM' | 'UNIFORM' | 'USER';
  /** BIGFILE tablespaces map to a single datafile (the simulator does not enforce this). */
  retentionGuarantee?: boolean;
  bigfile: boolean;
  /** Whether the tablespace is encrypted (ENCRYPTION USING …). */
  encrypted: boolean;
  encryption?: TablespaceEncryption;
  /** FLASHBACK ON | OFF — defaults to ON for permanent tablespaces. */
  flashbackOn: boolean;
  /** Initial extent size in bytes (set at CREATE TABLESPACE time). */
  initialExtent: number;
  /** Next extent size in bytes (controls future allocations under DICTIONARY mgmt). */
  nextExtent: number | null;
  /** Minimum extent length in bytes. */
  minExtentLength: number;
}

/**
 * Fill in the optional storage-attribute defaults for a tablespace.
 * Centralises the "what does Oracle assume when the DDL omits this?"
 * answers so views never have to invent values themselves.
 */
export function normaliseTablespace(
  ts: Partial<TablespaceMeta> & Pick<TablespaceMeta, 'name' | 'type' | 'status' | 'datafiles' | 'blockSize'>,
): Omit<TablespaceMeta, 'number'> & Partial<Pick<TablespaceMeta, 'number'>> {
  return {
    name: ts.name.toUpperCase(),
    ...(ts.number === undefined ? {} : { number: ts.number }),
    type: ts.type,
    status: ts.status,
    datafiles: ts.datafiles,
    blockSize: ts.blockSize,
    logging: ts.logging ?? ts.type !== 'TEMPORARY',
    forceLogging: ts.forceLogging ?? false,
    extentManagement: ts.extentManagement ?? 'LOCAL',
    segmentSpaceManagement: ts.segmentSpaceManagement ?? (ts.type === 'TEMPORARY' || ts.type === 'UNDO' || ts.name.toUpperCase() === 'SYSTEM' ? 'MANUAL' : 'AUTO'),
    allocationType: ts.allocationType ?? (ts.type === 'TEMPORARY' ? 'UNIFORM' : 'SYSTEM'),
    bigfile: ts.bigfile ?? false,
    encrypted: ts.encrypted ?? false,
    ...(ts.encryption === undefined ? {} : { encryption: ts.encryption }),
    flashbackOn: ts.flashbackOn ?? (ts.type === 'PERMANENT'),
    initialExtent: ts.initialExtent ?? (ts.type === 'TEMPORARY' ? 1048576 : 65536),
    nextExtent: ts.nextExtent ?? (ts.type === 'TEMPORARY' ? 1048576 : null),
    minExtentLength: ts.minExtentLength ?? (ts.type === 'TEMPORARY' ? 1048576 : 65536),
  };
}

const DICTIONARY_SCHEMAS: ReadonlySet<string> = new Set(['SYS', 'SYSTEM', 'XDB', 'OUTLN']);

export interface SerializedTable {
  readonly schema: string;
  readonly table: string;
  readonly meta: TableMeta;
  readonly rows: ReadonlyArray<readonly CellValue[]>;
  readonly sealedRows?: SealedData;
  readonly sealedColumns?: Readonly<Record<string, SealedData>>;
  readonly indexes?: readonly IndexMeta[];
}

export interface TablespaceEncryption {
  readonly key: WrappedKey;
  readonly keyVersion: number;
  readonly blocksEncrypted: number;
}

export interface TablespacePayload {
  readonly tablespace: string;
  readonly checkpointScn?: number;
  readonly tables: readonly SerializedTable[];
}

export interface SegmentPlacement {
  readonly schema: string;
  readonly table: string;
  readonly tablespace: string;
}

const NO_WRITER: UndoRecordsProvider = { sessionId: '0', undoRecordsFor: () => [] };

function segmentKeyOf(schema: string, table: string): string {
  return `${schema.toUpperCase()}.${table.toUpperCase()}`;
}

const SEEDED_DICTIONARY_SIZES: Readonly<Record<string, string>> = { SYSTEM: '800M', SYSAUX: '550M' };

function columnLayoutOf(meta: TableMeta): string {
  return JSON.stringify(meta.columns.map((column) => [column.name, column.dataType]));
}

export class OracleStorage extends BaseStorage {
  private keyRing: MasterKeyRing | null = null;
  private readonly sealedOnce = new Map<string, { readonly text: string; readonly key: string; readonly sealed: SealedData }>();
  private readonly pendingImages = new Map<string, SerializedTable>();

  readonly temporarySpace = new TemporarySpace(this);

  protected temporaryRowsLeaving(): void { this.temporarySpace.noteUsage(); }

  useKeyRing(ring: MasterKeyRing): void { this.keyRing = ring; }

  tablespaceKeyOf(schema: string, table: string): WrappedKey | undefined {
    const meta = this.tables.get(schema.toUpperCase())?.get(table.toUpperCase())?.meta;
    return meta === undefined || meta.temporary === true ? undefined : this.getTablespace(this.tablespaceOf(meta))?.encryption?.key;
  }

  encryptsRowsOf(schema: string, table: string): boolean {
    return this.tablespaceKeyOf(schema, table) !== undefined || this.getTableMeta(schema, table)?.encryptionKey !== undefined;
  }

  holdsEncryptedData(): boolean {
    return this.getAllTablespaces().some((ts) => ts.encryption !== undefined) || this.encryptedTables().length > 0;
  }

  encryptedTables(): TableMeta[] {
    return [...this.tables.values()].flatMap((bySchema) => [...bySchema.values()]).map((held) => held.meta).filter((meta) => meta.encryptionKey !== undefined);
  }

  newDataKey(algorithm: string, masterKeyId: string): WrappedKey {
    return createDataKey(algorithm, masterKeyId, this.keyRing!.masterKey(masterKeyId)!);
  }

  rewrapDataKeys(masterKeyId: string): void {
    const ring = this.keyRing!;
    const master = ring.masterKey(masterKeyId)!;
    for (const ts of this.getAllTablespaces()) {
      const renewed = ts.encryption === undefined ? null : rewrapDataKey(ts.encryption.key, ring, masterKeyId, master);
      if (renewed !== null) ts.encryption = { ...ts.encryption!, key: renewed };
    }
    for (const meta of this.encryptedTables()) meta.encryptionKey = rewrapDataKey(meta.encryptionKey!, ring, masterKeyId, master) ?? meta.encryptionKey;
  }

  private sealText(place: string, text: string, key: WrappedKey): SealedData | null {
    const known = this.sealedOnce.get(place);
    if (known !== undefined && known.text === text && known.key === key.wrapped) return known.sealed;
    const sealed = this.keyRing === null ? null : seal(text, key, this.keyRing);
    if (sealed !== null) this.sealedOnce.set(place, { text, key: key.wrapped, sealed });
    return sealed;
  }

  private sealedImage(clear: SerializedTable): SerializedTable | null {
    const place = segmentKeyOf(clear.schema, clear.table);
    const pending = this.pendingImages.get(place);
    if (pending !== undefined) return pending;
    if (clear.rows.length === 0) return clear;
    const key = this.tablespaceKeyOf(clear.schema, clear.table);
    if (key !== undefined) {
      const sealedRows = this.sealText(place, JSON.stringify(clear.rows), key);
      return sealedRows === null ? null : { ...clear, rows: [], sealedRows };
    }
    if (clear.meta.encryptionKey === undefined) return clear;
    const sealedColumns: Record<string, SealedData> = {};
    const rows = clear.rows.map((row) => [...row]);
    for (const [at, column] of clear.meta.columns.entries()) {
      if (column.encryption === undefined) continue;
      const sealed = this.sealText(`${place}.${column.name}`, JSON.stringify(rows.map((row) => row[at] ?? null)), clear.meta.encryptionKey);
      if (sealed === null) return null;
      sealedColumns[column.name] = sealed;
      for (const row of rows) row[at] = null;
    }
    return { ...clear, rows, sealedColumns };
  }

  private openedRows(held: SerializedTable): ReadonlyArray<readonly CellValue[]> | null {
    if (held.sealedRows !== undefined) {
      const text = this.keyRing === null ? null : unseal(held.sealedRows, this.keyRing);
      return text === null ? null : parseCells(text) as CellValue[][];
    }
    if (held.sealedColumns === undefined) return held.rows;
    const rows = held.rows.map((row) => [...row]);
    for (const [name, sealed] of Object.entries(held.sealedColumns)) {
      const text = this.keyRing === null ? null : unseal(sealed, this.keyRing);
      if (text === null) return null;
      const at = held.meta.columns.findIndex((column) => column.name === name);
      (parseCells(text) as CellValue[]).forEach((value, index) => { rows[index][at] = value; });
    }
    return rows;
  }

  openPendingImages(): void {
    for (const [place, held] of [...this.pendingImages]) {
      if (this.openedRows(held) === null) continue;
      this.pendingImages.delete(place);
      this.loadTable(held);
    }
  }

  redoImagesOf(changes: readonly UndoRecord[]): (UndoRecord | SegmentRedo)[] {
    const sealed = new Map<string, SegmentRedo>();
    const clear: UndoRecord[] = [];
    for (const change of changes) {
      if (!this.encryptsRowsOf(change.schema, change.table)) { clear.push(change); continue; }
      const { schema, table, seq } = change;
      sealed.set(segmentKeyOf(schema, table), {
        kind: 'segment', seq, schema, table, tablespace: this.tablespaceOfTable(schema, table) ?? null, after: this.serializeTable(schema, table),
      });
    }
    return [...clear, ...sealed.values()];
  }

  private readonly blockChanges = new BlockChangeLedger();
  private readonly heldRows = new WeakMap<object, readonly StorageRow[]>();

  override insertRow(schema: string, tableName: string, row: StorageRow): void {
    super.insertRow(schema, tableName, row);
    this.noteRowLengths(schema, tableName, [row]);
    const position = this.getRows(schema, tableName).length - 1;
    this.noteChangedRows(schema, tableName, position, position);
  }

  override insertRows(schema: string, tableName: string, rows: StorageRow[]): number {
    const inserted = super.insertRows(schema, tableName, rows);
    this.noteRowLengths(schema, tableName, rows.slice(0, 20));
    const end = this.getRows(schema, tableName).length;
    if (inserted > 0) this.noteChangedRows(schema, tableName, end - inserted, end - 1);
    return inserted;
  }

  override advanceUpdateScan(
    schema: string, tableName: string, scan: UpdateScan,
    predicate: (row: StorageRow) => boolean, updater: (row: StorageRow) => StorageRow | null,
    stop: () => boolean,
  ): boolean {
    return super.advanceUpdateScan(schema, tableName, scan, predicate, row => {
      this.noteChangedRows(schema, tableName, scan.at, scan.at);
      return updater(row);
    }, stop);
  }

  override finishDeleteScan(schema: string, tableName: string, scan: DeleteScan): number {
    for (const position of scan.removedAt) this.noteChangedRows(schema, tableName, position, position);
    return super.finishDeleteScan(schema, tableName, scan);
  }

  override dropTable(schema: string, name: string): void {
    super.dropTable(schema, name);
    this.blockChanges.forget(segmentKeyOf(schema, name));
  }

  useScnClock(clock: () => number): void {
    this.blockChanges.useClock(clock);
  }

  changedBlocksSince(tablespace: string, incrementalStartScn: number): number {
    const target = tablespace.toUpperCase();
    let changed = 0;
    for (const meta of this.getAllTables()) {
      if (this.tablespaceOf(meta) !== target) continue;
      changed += this.blockChanges.changedSince(segmentKeyOf(meta.schema, meta.name), incrementalStartScn);
    }
    return changed;
  }

  private noteChangedRows(schema: string, tableName: string, firstPosition: number, lastPosition: number): void {
    const meta = this.getTableMeta(schema, tableName);
    if (!meta) return;
    const perBlock = rowsPerBlock(averageRowLengthOf(meta));
    this.blockChanges.note(segmentKeyOf(schema, tableName), Math.floor(firstPosition / perBlock), Math.floor(lastPosition / perBlock));
  }

  private noteRowLengths(schema: string, tableName: string, rows: readonly StorageRow[]): void {
    const meta = this.getTableMeta(schema, tableName);
    if (!meta || rows.length === 0 || (meta.rowLengthSamples ?? 0) >= 2000) return;
    for (const row of rows) {
      meta.rowLengthTotal = (meta.rowLengthTotal ?? 0) + meta.columns.reduce((sum, c, i) => sum + storedValueLength(row[i], c.dataType.name), 0);
      meta.rowLengthSamples = (meta.rowLengthSamples ?? 0) + 1;
    }
  }

  private tablespaces: Map<string, TablespaceMeta> = new Map();
  private highestTablespaceNumber = -1;
  private readonly txnCoordinator = new TransactionCoordinator();
  private alertSink: ((message: string) => void) | null = null;

  constructor() {
    super();
    this.initDefaultTablespaces();
    this.initDual();
    this.initAuditSessionSequence();
  }

  nextAuditSessionId(): number {
    if (!this.sequenceExists('SYS', AUDIT_SESSION_SEQUENCE)) this.initAuditSessionSequence();
    return this.nextVal('SYS', AUDIT_SESSION_SEQUENCE);
  }

  private initAuditSessionSequence(): void {
    this.createSequence('SYS', createSequenceMeta(AUDIT_SESSION_SEQUENCE, { maxValue: AUDIT_SESSION_MAX_VALUE, cache: AUDIT_SESSION_CACHE, cycle: true }));
  }

  getTransactionCoordinator(): TransactionCoordinator {
    return this.txnCoordinator;
  }

  private initDefaultTablespaces(): void {
    const oradata = ORACLE_CONFIG.ORADATA;
    const seed: Array<Omit<TablespaceMeta, 'logging' | 'forceLogging' | 'extentManagement' | 'segmentSpaceManagement' | 'allocationType' | 'bigfile' | 'encrypted' | 'flashbackOn' | 'initialExtent' | 'nextExtent' | 'minExtentLength' | 'number'>> = [
      { name: 'SYSTEM', type: 'PERMANENT', status: 'ONLINE', datafiles: [{ path: `${oradata}/system01.dbf`, size: SEEDED_DICTIONARY_SIZES.SYSTEM, autoextend: true }], blockSize: 8192 },
      { name: 'SYSAUX', type: 'PERMANENT', status: 'ONLINE', datafiles: [{ path: `${oradata}/sysaux01.dbf`, size: SEEDED_DICTIONARY_SIZES.SYSAUX, autoextend: true }], blockSize: 8192 },
      { name: 'UNDOTBS1', type: 'UNDO', status: 'ONLINE', datafiles: [{ path: `${oradata}/undotbs01.dbf`, size: '200M', autoextend: true }], blockSize: 8192 },
      { name: 'TEMP', type: 'TEMPORARY', status: 'ONLINE', datafiles: [{ path: `${oradata}/temp01.dbf`, size: '100M', autoextend: true }], blockSize: 8192 },
      { name: 'USERS', type: 'PERMANENT', status: 'ONLINE', datafiles: [{ path: `${oradata}/users01.dbf`, size: '100M', autoextend: true }], blockSize: 8192 },
    ];
    for (const ts of seed) this.registerTablespace(normaliseTablespace(ts));
  }

  protected override indexValueSemantics(): IndexValueSemantics {
    return { toDate: implicitToDate };
  }

  private initDual(): void {
    const dualCol: ColumnMeta = { name: 'DUMMY', dataType: oracleVarchar2(1), ordinalPosition: 0 };
    const dualMeta: TableMeta = { schema: 'SYS', name: 'DUAL', columns: [dualCol], constraints: [], tablespace: 'SYSTEM', rowCount: 0 };
    this.createTable(dualMeta);
    this.insertRow('SYS', 'DUAL', ['X']);
  }

  // ── Tablespace management ────────────────────────────────────────

  createTablespace(ts: Partial<TablespaceMeta> & Pick<TablespaceMeta, 'name' | 'type' | 'status' | 'datafiles' | 'blockSize'>): void {
    if (this.tablespaces.has(ts.name.toUpperCase())) {
      throw new OracleError(1543, oracleError(ORACLE_ERRORS.ORA_01543, ts.name.toUpperCase()).replace(/^ORA-\d+: /, ''));
    }
    this.registerTablespace(normaliseTablespace(ts));
  }

  private registerTablespace(ts: ReturnType<typeof normaliseTablespace>): void {
    const number = ts.number ?? this.highestTablespaceNumber + 1;
    this.highestTablespaceNumber = Math.max(this.highestTablespaceNumber, number);
    const registered: TablespaceMeta = { ...ts, number };
    this.tablespaces.set(ts.name, registered);
    this.numberDatafiles(registered);
  }

  restoreTablespace(ts: TablespaceMeta): void {
    const existing = this.getTablespace(ts.name);
    if (existing === undefined) { this.createTablespace(ts); return; }
    Object.assign(existing, ts);
    this.numberDatafiles(existing);
  }

  private numberDatafiles(ts: TablespaceMeta): void {
    if (ts.type === 'TEMPORARY') return;
    const taken = new Set(this.permanentEntries().map(({ entry }) => entry.fileNo));
    for (const entry of ts.datafiles) {
      if (entry.fileNo !== undefined) continue;
      let free = 1;
      while (taken.has(free)) free++;
      entry.fileNo = free;
      taken.add(free);
    }
  }

  private permanentEntries(): { tablespace: TablespaceMeta; entry: DatafileEntry }[] {
    return this.getAllTablespaces().filter((ts) => ts.type !== 'TEMPORARY')
      .flatMap((tablespace) => tablespace.datafiles.map((entry) => ({ tablespace, entry })));
  }

  numberedDatafiles(): NumberedDatafile[] {
    return this.permanentEntries()
      .map(({ tablespace, entry }) => ({ fileNo: entry.fileNo!, relativeFileNo: tablespace.bigfile ? BIGFILE_RELATIVE_NUMBER : entry.fileNo!, tablespace, entry }))
      .sort((a, b) => a.fileNo - b.fileNo);
  }

  dropTablespace(name: string): void {
    if (!this.tablespaces.has(name.toUpperCase())) {
      throw new Error(`Tablespace ${name} does not exist`);
    }
    this.tablespaces.delete(name.toUpperCase());
  }

  usesFreelists(tablespace: string): boolean {
    return this.getTablespace(tablespace)?.segmentSpaceManagement === 'MANUAL';
  }

  getTablespace(name: string): TablespaceMeta | undefined {
    return this.tablespaces.get(name.toUpperCase());
  }

  getAllTablespaces(): TablespaceMeta[] {
    return Array.from(this.tablespaces.values()).sort((a, b) => a.number - b.number);
  }

  removeTablespacesCreatedAfter(scn: number): { name: string; type: 'PERMANENT' | 'TEMPORARY' | 'UNDO'; datafiles: string[] }[] {
    const later = this.getAllTablespaces().filter((tablespace) => tablespace.datafiles.length > 0 && tablespace.datafiles.every((file) => (file.creation?.scn ?? 0) > scn));
    for (const { name } of later) {
      for (const table of this.getAllTables().filter((candidate) => this.tablespaceOf(candidate) === name)) this.dropTable(table.schema, table.name);
      this.dropTablespace(name);
    }
    return later.map(({ name, type, datafiles }) => ({ name, type: type ?? 'PERMANENT', datafiles: datafiles.map((file) => file.path) }));
  }

  rewindDatafiles(checkpoint: { readonly scn: number; readonly timeMs: number }): void {
    for (const tablespace of this.getAllTablespaces()) {
      if (tablespace.type === 'TEMPORARY' || tablespace.status === 'READ ONLY') continue;
      for (const entry of tablespace.datafiles) {
        if (entry.offline === true) continue;
        entry.needsRecovery = true;
        entry.restoredCheckpoint = checkpoint;
      }
    }
  }

  settleDatafilesAt(scn: number): void {
    for (const entry of this.getAllTablespaces().flatMap((tablespace) => tablespace.datafiles)) {
      if (entry.restoredCheckpoint?.scn !== scn) continue;
      delete entry.needsRecovery;
      delete entry.restoredCheckpoint;
      this.leaveOnlineBackup(entry);
    }
  }

  leaveOnlineBackup(entry: DatafileEntry): void {
    if (entry.onlineBackup !== undefined) entry.onlineBackup = { ...entry.onlineBackup, active: false };
  }

  abandonOnlineBackups(): void {
    for (const { entry } of this.permanentEntries()) {
      if (entry.onlineBackup?.active !== true) continue;
      entry.needsRecovery = true;
      entry.restoredCheckpoint = { scn: entry.onlineBackup.scn, timeMs: entry.onlineBackup.timeMs };
    }
  }

  removeDatafile(tablespace: TablespaceMeta, path: string): void {
    tablespace.datafiles = tablespace.datafiles.filter(entry => entry.path !== path);
  }

  /**
   * Canonical datafile enumeration, temp files excluded, exactly like V$DATAFILE.
   * Single source of truth shared by the dictionary views, the RMAN
   * context and the instance's open-time existence checks, so they all
   * agree on file numbers and paths.
   */
  listDatafiles(): ListedDatafile[] {
    return this.numberedDatafiles().map(({ tablespace, entry }) => this.listedDatafile(tablespace, entry));
  }

  private listedDatafile(ts: TablespaceMeta, df: DatafileEntry): ListedDatafile {
    return {
      fileNo: df.fileNo!, path: df.path, sizeBytes: parseSize(df.size), tablespace: ts.name, readOnly: ts.status === 'READ ONLY', offline: ts.status === 'OFFLINE' || df.offline === true,
      ...(df.needsRecovery === true ? { needsRecovery: true } : {}),
      ...(df.onlineBackup?.active === true ? { inOnlineBackup: true } : {}),
      ...(df.frozenCheckpoint === undefined ? {} : { frozenCheckpointScn: df.frozenCheckpoint.scn, frozenCheckpointTimeMs: df.frozenCheckpoint.timeMs }),
      ...(df.restoredCheckpoint === undefined ? {} : { restoredCheckpointScn: df.restoredCheckpoint.scn }),
      ...(df.creation === undefined ? {} : { creation: df.creation }),
      ...(df.copyTag === undefined ? {} : { copyTag: df.copyTag }),
    };
  }

  listTempfiles(): { fileNo: number; path: string; sizeBytes: number; tablespace: string; autoextend: boolean; maxSizeBytes: number }[] {
    const out: { fileNo: number; path: string; sizeBytes: number; tablespace: string; autoextend: boolean; maxSizeBytes: number }[] = [];
    let fileNo = 1;
    for (const ts of this.getAllTablespaces()) {
      if (ts.type !== 'TEMPORARY') continue;
      for (const df of ts.datafiles) {
        out.push({ fileNo: fileNo++, path: df.path, sizeBytes: parseSize(df.size), tablespace: ts.name, autoextend: df.autoextend, maxSizeBytes: this.datafileMaxBytes(df, ts.bigfile) });
      }
    }
    return out;
  }

  datafileState(fileNo: number): { fileNo: number; path: string; tablespace: TablespaceMeta; entry: TablespaceMeta['datafiles'][number] } | null {
    const found = this.numberedDatafiles().find((file) => file.fileNo === fileNo);
    return found === undefined ? null : { fileNo, path: found.entry.path, tablespace: found.tablespace, entry: found.entry };
  }

  datafileStateByPath(path: string): ReturnType<OracleStorage['datafileState']> {
    const found = this.listDatafiles().find((file) => file.path === path);
    return found === undefined ? null : this.datafileState(found.fileNo);
  }

  datafileIsOffline(fileNo: number): boolean {
    const state = this.datafileState(fileNo);
    return state !== null && (state.tablespace.status === 'OFFLINE' || state.entry.offline === true);
  }

  firstUnavailableDatafile(schema: string, table: string): { fileNo: number; path: string } | null {
    const file = this.datafilesOfTable(schema, table).find((candidate) => candidate.offline);
    return file === undefined ? null : { fileNo: file.fileNo, path: file.path };
  }

  firstDatafileWhere(schema: string, table: string, lost: (path: string) => boolean): { fileNo: number; path: string } | null {
    const file = this.datafilesOfTable(schema, table).find((candidate) => lost(candidate.path));
    return file === undefined ? null : { fileNo: file.fileNo, path: file.path };
  }

  firstReadOnlyDatafile(schema: string, table: string): { fileNo: number; path: string } | null {
    const file = this.datafilesOfTable(schema, table).find((candidate) => candidate.readOnly);
    return file === undefined ? null : { fileNo: file.fileNo, path: file.path };
  }

  datafilesOfTable(schema: string, table: string): ListedDatafile[] {
    const name = this.tablespaceOfTable(schema, table);
    const tablespace = name === undefined ? undefined : this.tablespaces.get(name.toUpperCase());
    if (tablespace === undefined || tablespace.type === 'TEMPORARY') return [];
    return tablespace.datafiles.map(entry => this.listedDatafile(tablespace, entry)).sort((a, b) => a.fileNo - b.fileNo);
  }

  defaultTablespaceFor(schema: string): string {
    return DICTIONARY_SCHEMAS.has(schema.toUpperCase()) ? 'SYSTEM' : 'USERS';
  }

  tablespaceOfTable(schema: string, table: string): string | undefined {
    const meta = this.tables.get(schema.toUpperCase())?.get(table.toUpperCase())?.meta;
    return meta === undefined ? undefined : this.tablespaceOf(meta);
  }

  /** LOGGING est le defaut ; FORCE LOGGING, lui, se decide sur l'instance. */
  tablespaceIsLogging(name: string): boolean {
    return this.tablespaces.get(name.toUpperCase())?.logging ?? true;
  }

  tablespaceOf(meta: TableMeta): string {
    return (meta.tablespace ?? this.defaultTablespaceFor(meta.schema)).toUpperCase();
  }

  captureDictionary(): () => void {
    const rowLists = new Set<object>([...this.tables.values()].flatMap(bySchema => [...bySchema.values()].map(held => held.rows)));
    const restore = captureFields(this, ['tables', 'sequences', 'clusters', 'indexes', 'views', 'triggers', 'synonyms', 'tablespaces'], rowLists);
    return () => {
      const newest = Math.max(0, ...[...this.tables.values()].flatMap(bySchema => [...bySchema.values()].map(held => held.epoch)));
      restore();
      for (const bySchema of this.tables.values()) for (const held of bySchema.values()) held.epoch = newest + 1;
    };
  }

  private committedRowsOf(schema: string, table: string, rows: StorageRow[]): StorageRow[] {
    if (this.getTableMeta(schema, table)?.temporary === true) return rows;
    return this.txnCoordinator.committedImageFor(NO_WRITER, schema, table, () => rows) ?? rows;
  }

  committedRows(schema: string, table: string): StorageRow[] {
    return [...this.committedRowsOf(schema, table, this.getRows(schema, table))];
  }

  private rowsToHold(owner: object, rows: readonly StorageRow[]): readonly StorageRow[] {
    const last = this.heldRows.get(owner);
    if (last !== undefined && last.length === rows.length && last.every((row, at) => row === rows[at])) return last;
    const held = [...rows];
    this.heldRows.set(owner, held);
    return held;
  }

  serializeTable(schema: string, table: string): SerializedTable | null {
    const held = this.tables.get(schema.toUpperCase())?.get(table.toUpperCase());
    if (held === undefined) return null;
    return this.sealedImage({ schema: schema.toUpperCase(), table: table.toUpperCase(), meta: structuredClone(held.meta), rows: this.rowsToHold(held, this.committedRowsOf(schema, table, held.rows)), indexes: structuredClone(this.getIndexes(schema, table)) });
  }

  segmentTablespaces(): Map<string, SegmentPlacement> {
    const placed = new Map<string, SegmentPlacement>();
    for (const [schema, bySchema] of this.tables) {
      for (const [table, held] of bySchema) placed.set(segmentKeyOf(schema, table), { schema, table, tablespace: this.tablespaceOf(held.meta) });
    }
    return placed;
  }

  serializeTablespace(name: string, checkpointScn?: number): TablespacePayload | null {
    const wanted = name.toUpperCase();
    const tables: SerializedTable[] = [];
    for (const [schema, bySchema] of this.tables) {
      for (const [table, held] of bySchema) {
        if (this.tablespaceOf(held.meta) !== wanted) continue;
        const image = this.sealedImage({
          schema, table,
          meta: held.meta,
          rows: this.rowsToHold(held, this.committedRowsOf(schema, table, held.rows)),
          indexes: this.getIndexes(schema, table),
        });
        if (image === null) return null;
        tables.push(image);
      }
    }
    return { tablespace: wanted, ...(checkpointScn === undefined ? {} : { checkpointScn }), tables };
  }

  private restoreIndexes(schema: string, table: string, restored: readonly IndexMeta[] | undefined): void {
    if (restored === undefined) return;
    const keyOf = (index: IndexMeta): string => `${indexOwnerOf(index, schema)}.${index.name.toUpperCase()}`;
    const kept = new Set(restored.map(keyOf));
    for (const index of this.getIndexes(schema, table)) if (!kept.has(keyOf(index))) this.dropIndex(indexOwnerOf(index, schema), index.name);
    const present = new Set(this.getIndexes(schema, table).map(keyOf));
    for (const index of restored) if (!present.has(keyOf(index))) this.createIndex(indexOwnerOf(index, schema), { ...index });
  }

  loadSegment(held: SerializedTable): boolean {
    return this.loadTable(held);
  }

  loadTablespace(payload: TablespacePayload): number {
    if (payload.checkpointScn !== undefined) {
      const kept = new Set(payload.tables.map((held) => segmentKeyOf(held.schema, held.table)));
      for (const [key, placement] of this.segmentTablespaces()) {
        if (placement.tablespace === payload.tablespace.toUpperCase() && !kept.has(key)) this.dropTable(placement.schema, placement.table);
      }
    }
    return payload.tables.filter((held) => this.loadTable(held)).length;
  }

  private loadTable(held: SerializedTable): boolean {
    const schema = held.schema.toUpperCase();
    const table = held.table.toUpperCase();
    let target = this.tables.get(schema)?.get(table);
    if (!target) {
      this.createTable(held.meta);
      target = this.tables.get(schema)?.get(table);
      if (!target) return false;
    }
    const rows = target.meta.temporary === true ? [] : this.openedRows(held);
    if (rows === null) {
      this.pendingImages.set(segmentKeyOf(schema, table), held);
      this.restoreIndexes(schema, table, held.indexes);
      return true;
    }
    if (columnLayoutOf(held.meta) !== columnLayoutOf(target.meta)) {
      target.meta.columns = held.meta.columns;
      target.meta.constraints = held.meta.constraints;
    }
    forgetNumbering(target.rows);
    replaceContents(target.rows, rows.map((row) => [...row]));
    target.epoch = BaseStorage.epochSource++;
    restartNumbering(target.meta);
    target.meta.rowCount = target.rows.length;
    target.meta.peakRowCount = Math.max(target.meta.peakRowCount ?? 0, target.rows.length);
    if (target.rows.length > 0) target.meta.segmentCreated = true;
    this.restoreIndexes(schema, table, held.indexes);
    return true;
  }

  tablespaceExists(name: string): boolean {
    return this.tablespaces.has(name.toUpperCase());
  }

  /** Append a datafile to an existing tablespace. */
  addDatafileToTablespace(
    tablespaceName: string,
    datafile: { path: string; size: string; autoextend: boolean; nextSize?: string },
  ): TablespaceMeta | null {
    const ts = this.tablespaces.get(tablespaceName.toUpperCase());
    if (!ts) return null;
    ts.datafiles.push(datafile);
    this.numberDatafiles(ts);
    return ts;
  }

  /** Update a tablespace status (ONLINE / OFFLINE / READ ONLY). */
  setTablespaceStatus(name: string, status: TablespaceMeta['status'], frozenAt?: FrozenCheckpoint): TablespaceMeta | null {
    const ts = this.tablespaces.get(name.toUpperCase());
    if (!ts) return null;
    ts.status = status;
    for (const df of ts.datafiles) {
      if (status === 'ONLINE') delete df.frozenCheckpoint;
      else if (frozenAt !== undefined) df.frozenCheckpoint = frozenAt;
    }
    return ts;
  }

  setTablespaceEncryption(name: string, encryption: TablespaceEncryption | null): void {
    const ts = this.tablespaces.get(name.toUpperCase());
    if (!ts) return;
    ts.encrypted = encryption !== null;
    if (encryption === null) delete ts.encryption;
    else ts.encryption = encryption;
  }

  /** Rename a tablespace (keys + meta name). */
  renameTablespace(oldName: string, newName: string): TablespaceMeta | null {
    const key = oldName.toUpperCase();
    const ts = this.tablespaces.get(key);
    if (!ts) return null;
    const newKey = newName.toUpperCase();
    if (this.tablespaces.has(newKey)) {
      throw oracleFailure(ORACLE_ERRORS.ORA_02154, newKey);
    }
    ts.name = newKey;
    this.tablespaces.delete(key);
    this.tablespaces.set(newKey, ts);
    return ts;
  }

  /**
   * Resize a datafile (no validation of MAXSIZE / autoextend bounds —
   * the simulator doesn't allocate real bytes).
   * @returns the owning tablespace name, or `null` if no datafile matched.
   */
  resizeDatafile(path: string, size: string): string | null {
    for (const ts of this.tablespaces.values()) {
      const df = ts.datafiles.find(d => d.path === path);
      if (df) { resizeTo(df, size); return ts.name; }
    }
    return null;
  }

  /** Flip the AUTOEXTEND flag on a datafile. */
  setDatafileAutoextend(path: string, on: boolean, next?: string, maxSize?: string): string | null {
    for (const ts of this.tablespaces.values()) {
      const df = ts.datafiles.find(d => d.path === path);
      if (df) {
        df.autoextend = on;
        if (on && next !== undefined) df.nextSize = next;
        if (on && maxSize !== undefined) df.maxSize = maxSize;
        return ts.name;
      }
    }
    return null;
  }

  /**
   * Rename a datafile path inside whichever tablespace owns it.
   * @returns the tablespace name if the rename happened, `null` otherwise.
   */
  describeInControlFile(listed: readonly string[], placeholder: (fileNo: number) => string): void {
    for (const { fileNo, entry } of this.numberedDatafiles()) {
      if (listed.includes(entry.path)) continue;
      Object.assign(entry, { path: placeholder(fileNo), offline: true, needsRecovery: true, unlisted: true });
    }
    for (const tablespace of this.getAllTablespaces()) if (tablespace.type === 'TEMPORARY') tablespace.datafiles = [];
  }

  switchUnlistedDatafile(path: string, newPath: string): boolean {
    const entry = this.numberedDatafiles().map((file) => file.entry).find((candidate) => candidate.path === path);
    if (entry?.unlisted !== true) return false;
    Object.assign(entry, { path: newPath, offline: undefined, needsRecovery: undefined, unlisted: undefined });
    return true;
  }

  revealUnlistedDatafiles(): void {
    for (const { entry } of this.numberedDatafiles()) entry.unlisted = undefined;
  }

  renameDatafile(oldPath: string, newPath: string): string | null {
    for (const ts of this.tablespaces.values()) {
      const df = ts.datafiles.find(d => d.path === oldPath);
      if (df) {
        df.path = newPath;
        return ts.name;
      }
    }
    return null;
  }

  setAlertSink(sink: (message: string) => void): void {
    this.alertSink = sink;
  }

  getTablespaceAllocatedBytes(name: string): number {
    const ts = this.tablespaces.get(name.toUpperCase());
    if (!ts) return 0;
    return ts.datafiles.reduce((sum, df) => sum + parseSize(df.size), 0);
  }

  getTablespaceUsedBytes(name: string): number {
    return this.seededDictionaryBytes(name) + estimateTablespaceUsedBytes(this, name);
  }

  seededDictionaryBytes(tablespace: string): number {
    const seeded = parseSize(SEEDED_DICTIONARY_SIZES[tablespace.toUpperCase()]);
    return seeded === 0 ? 0 : seeded - fileHeaderBytes(seeded);
  }

  getTablespaceFreeBytes(name: string): number {
    return Math.max(this.getTablespaceAllocatedBytes(name) - this.getTablespaceUsedBytes(name), 0);
  }

  datafileMaxBytes(df: DatafileEntry, bigfile?: boolean): number {
    if (!df.autoextend) return parseSize(df.size);
    return fileCeilingBytes(df.maxSize, bigfile);
  }

  reserveTablespaceSpace(name: string, growthBytes: number): TablespaceCapacityResult {
    const ts = this.tablespaces.get(name.toUpperCase());
    if (!ts) return { ok: true, shortfallBytes: 0 };
    let free = this.getTablespaceFreeBytes(ts.name);
    if (free >= growthBytes) return { ok: true, shortfallBytes: 0 };

    for (const df of ts.datafiles) {
      if (free >= growthBytes) break;
      if (!df.autoextend) continue;
      const current = parseSize(df.size);
      const maxBytes = this.datafileMaxBytes(df, ts.bigfile);
      if (current >= maxBytes) continue;
      const shortfall = growthBytes - free;
      const step = autoextendIncrementBytes(df);
      const increment = Math.max(1, Math.ceil(shortfall / step)) * step;
      const newSize = Math.min(current + increment, maxBytes);
      if (newSize <= current) continue;
      resizeTo(df, String(newSize));
      free += newSize - current;
      this.alertSink?.(
        `Extending datafile ${df.path} from ${current} to ${newSize} bytes ` +
        `(tablespace ${ts.name} AUTOEXTEND)`,
      );
    }

    return { ok: free >= growthBytes, shortfallBytes: Math.max(growthBytes - free, 0) };
  }
}
