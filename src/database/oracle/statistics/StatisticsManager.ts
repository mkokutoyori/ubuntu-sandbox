/**
 * StatisticsManager — Oracle table/column/index statistics.
 *
 * Backed by concrete classes for each kind. Populated by
 * `DBMS_STATS` package routines (GATHER_TABLE_STATS / GATHER_SCHEMA_STATS).
 *
 * The classes hold every column DBA_TAB_STATISTICS / DBA_TAB_COL_STATISTICS /
 * DBA_TAB_HISTOGRAMS surface, even when the simulator does not compute
 * them yet (e.g. CLUSTER_FACTOR, BLEVEL) — defaults match Oracle's
 * "freshly gathered" appearance.
 */



import { indexOwnerOf, indexedTableSchemaOf } from '../../engine/storage/BaseStorage';
import type { CellValue, ClusterMeta, IndexMeta, StorageRow, TableMeta } from '../../engine/storage/BaseStorage';
import type { OracleStorage } from '../OracleStorage';
import { hostNowDate } from '../time/OracleHostClock';
import { allocateExtents, allocatePartitionExtents, BLOCK_HEADER_BYTES, indexLeafBlocks, ROW_SLOT_BYTES, rowsPerBlock, storedValueLength, tableHighWaterBlocks } from '../storage/BlockModel';
import { footprintOf } from '../storage/SegmentCatalog';
import { locatePartition } from '../partitioning/PartitionRouter';
import { StatisticsPreferences } from './StatisticsPreferences';
import { columnStatisticsInternalHex, compareColumnValues } from './ColumnValueEncoding';

const PARTITION_EXTENT_OVERHEAD_BLOCKS = 18;

export type HistogramKind = 'NONE' | 'FREQUENCY' | 'HEIGHT BALANCED' | 'HYBRID' | 'TOP-FREQUENCY';

export class TableStatistics {
  constructor(
    readonly owner: string,
    readonly tableName: string,
    readonly numRows: number,
    readonly blocks: number,
    readonly emptyBlocks: number,
    readonly avgSpace: number,
    readonly chainCount: number,
    readonly avgRowLen: number,
    readonly sampleSize: number,
    readonly lastAnalyzed: Date,
    /** Stale flag, mutated by GATHER_STATS / SET_TABLE_STATS. */
    readonly stale: boolean = false,
    /** Global vs partition-level — we only model GLOBAL stats. */
    readonly statType: 'GLOBAL' | 'PARTITION' | 'SUBPARTITION' = 'GLOBAL',
  ) {}
}

export class ColumnStatistics {
  constructor(
    readonly owner: string,
    readonly tableName: string,
    readonly columnName: string,
    readonly numDistinct: number,
    readonly numNulls: number,
    readonly numBuckets: number,
    readonly density: number,
    readonly avgColLen: number,
    readonly lowValue: string,
    readonly highValue: string,
    readonly histogram: HistogramKind,
    readonly lastAnalyzed: Date,
    readonly sampleSize: number,
    readonly analyzed: boolean = false,
    readonly bounds: readonly [lowest: CellValue, highest: CellValue] | undefined = undefined,
  ) {}
}

const MOST_BUCKETS = 254;
const AUTOMATIC_METHOD = 'FOR ALL COLUMNS SIZE AUTO';

export function deservesHistogram(values: readonly CellValue[]): boolean {
  const counts = new Map<string, number>();
  for (const value of values) if (value !== null && value !== undefined) counts.set(String(value), (counts.get(String(value)) ?? 0) + 1);
  if (counts.size === 0) return false;
  if (counts.size <= MOST_BUCKETS) return true;
  const popular = values.length / MOST_BUCKETS;
  for (const count of counts.values()) if (count > popular) return true;
  return false;
}

export interface AutomaticHistogram {
  readonly used: boolean;
  readonly deserved: () => boolean;
}

export function histogramSizeFor(methodOpt: string | undefined, column: string, all: readonly string[], indexed: readonly string[], automatic: AutomaticHistogram): number {
  const text = (methodOpt ?? AUTOMATIC_METHOD).toUpperCase().trim();
  if (text === '') return 1;
  const upper = column.toUpperCase();
  let size = 1;
  for (const clause of text.split(/\bFOR\b/).map(part => part.trim()).filter(Boolean)) {
    const all_ = /^ALL\s+(?:INDEXED\s+|HIDDEN\s+)?COLUMNS\b\s*(?:SIZE\s+(\w+))?/.exec(clause);
    const wanted = (token: string | undefined): number => (token === undefined ? 75 : token === 'SKEWONLY' || (token === 'AUTO' && automatic.used) ? (automatic.deserved() ? MOST_BUCKETS : 1) : token === 'AUTO' ? 1 : token === 'REPEAT' ? 1 : Number(token));
    if (all_ !== null) {
      const indexedOnly = /^ALL\s+INDEXED/.test(clause);
      if (!indexedOnly || indexed.some(name => name.toUpperCase() === upper)) size = wanted(all_[1]);
      continue;
    }
    const listed = /^COLUMNS\s+(.*)$/.exec(clause);
    if (listed !== null) {
      let current = 75;
      for (const token of listed[1].split(/\s+/)) {
        if (token === 'SIZE') continue;
        if (/^\d+$/.test(token) || ['AUTO', 'SKEWONLY', 'REPEAT'].includes(token)) { current = wanted(token); continue; }
        if (token.replace(/[",]/g, '') === upper && all.some(name => name.toUpperCase() === upper)) size = current;
      }
      const sized = /\bSIZE\s+(\w+)\s*$/.exec(listed[1]);
      if (sized !== null && listed[1].split(/\s+/).filter(token => token.replace(/[",]/g, '') === upper).length > 0) size = wanted(sized[1]);
    }
  }
  return Number.isFinite(size) ? Math.min(MOST_BUCKETS, size) : 1;
}

export function buildHistogram(values: readonly CellValue[], size: number): { kind: HistogramKind; buckets: { endpoint: number; value: string }[] } | null {
  const non = values.filter(v => v !== null && v !== undefined).sort(compareColumnValues);
  if (non.length === 0) return null;
  const counts: { value: CellValue; count: number }[] = [];
  for (const v of non) {
    const last = counts[counts.length - 1];
    if (last !== undefined && compareColumnValues(last.value, v) === 0) last.count++; else counts.push({ value: v, count: 1 });
  }
  if (counts.length <= size) {
    let running = 0;
    return { kind: 'FREQUENCY', buckets: counts.map(entry => ({ endpoint: (running += entry.count), value: String(entry.value) })) };
  }
  const per = non.length / size;
  const buckets: { endpoint: number; value: string }[] = [{ endpoint: 0, value: String(non[0]) }];
  for (let i = 1; i <= size; i++) buckets.push({ endpoint: i, value: String(non[Math.min(non.length - 1, Math.ceil(i * per) - 1)]) });
  return { kind: 'HYBRID', buckets };
}

export class HistogramBucket {
  constructor(
    readonly owner: string,
    readonly tableName: string,
    readonly columnName: string,
    readonly endpointNumber: number,
    readonly endpointValue: string,
    readonly endpointActualValue: string,
  ) {}
}

export class IndexStatistics {
  constructor(
    readonly owner: string,
    readonly indexName: string,
    readonly tableName: string,
    readonly bLevel: number,
    readonly leafBlocks: number,
    readonly distinctKeys: number,
    readonly avgLeafBlocksPerKey: number,
    readonly avgDataBlocksPerKey: number,
    readonly clusterFactor: number,
    readonly numRows: number,
    readonly sampleSize: number,
    readonly lastAnalyzed: Date,
  ) {}
}

export interface UnloadedStatistics {
  readonly table: TableStatistics;
  readonly columns: readonly ColumnStatistics[];
  readonly indexes: readonly IndexStatistics[];
  readonly histograms: readonly HistogramBucket[];
}

export interface PartitionStatistics {
  readonly owner: string;
  readonly tableName: string;
  readonly partitionName: string;
  readonly position: number;
  readonly numRows: number;
  readonly blocks: number;
  readonly avgRowLen: number;
  readonly sampleSize: number;
  readonly lastAnalyzed: Date;
}

export interface TableModifications {
  inserts: number;
  updates: number;
  deletes: number;
  timestamp: Date;
}

function averageStoredLength(values: readonly CellValue[], typeName: string): number {
  const present = values.filter(value => value !== null && value !== undefined);
  return present.length === 0 ? 0 : present.reduce<number>((sum, value) => sum + storedValueLength(value, typeName), 0) / present.length;
}

function compareKeyParts(left: CellValue, right: CellValue): number {
  if (left === null || right === null || left === undefined || right === undefined) return Number(left === null || left === undefined) - Number(right === null || right === undefined);
  if (typeof left === 'number' && typeof right === 'number') return left - right;
  if (left instanceof Date && right instanceof Date) return left.getTime() - right.getTime();
  const [one, other] = [String(left), String(right)];
  return one < other ? -1 : one > other ? 1 : 0;
}

function compareRowsOn(positions: readonly number[], left: StorageRow, right: StorageRow): number {
  for (const at of positions) {
    const order = at < 0 ? 0 : compareKeyParts(left[at], right[at]);
    if (order !== 0) return order;
  }
  return 0;
}

const keyTextOf = (row: StorageRow, at: number): string => (at >= 0 ? String(row[at] ?? '') : '');

function distinctKeysOf(rows: readonly StorageRow[], [first, ...others]: readonly number[]): number {
  const seen = new Set<string>();
  for (const row of rows) {
    let key = keyTextOf(row, first);
    for (const at of others) key += `\x00${keyTextOf(row, at)}`;
    seen.add(key);
  }
  return seen.size;
}

function storedBytesOf(rows: readonly StorageRow[], at: number, typeName: string): number {
  let bytes = 0;
  for (const row of rows) bytes += storedValueLength(row[at], typeName);
  return bytes;
}

export class StatisticsManager {
  private tableStats = new Map<string, TableStatistics>();
  private columnStats = new Map<string, ColumnStatistics>();
  private histogramBuckets: HistogramBucket[] = [];
  private indexStats = new Map<string, IndexStatistics>();
  private modifications = new Map<string, TableModifications>();
  private partitionStats = new Map<string, PartitionStatistics[]>();
  private partitionIndexStats = new Map<string, { partitionName: string; position: number; stats: IndexStatistics }[]>();
  private partitionColumnStats = new Map<string, { partitionName: string; position: number; stats: ColumnStatistics }[]>();

  private columnsUsed = new Set<string>();
  private lockedStatistics = new Map<string, Set<'DATA' | 'CACHE'>>();

  readonly preferences = new StatisticsPreferences();

  constructor(private readonly storage: OracleStorage) {}

  noteColumnUse(owner: string, table: string, column: string): void {
    this.columnsUsed.add(`${owner}.${table}.${column}`.toUpperCase());
  }

  lockedStattype(owner: string, tableName: string): 'ALL' | 'DATA' | 'CACHE' | null {
    const locked = this.lockedStatistics.get(`${owner.toUpperCase()}.${tableName.toUpperCase()}`);
    if (locked === undefined || locked.size === 0) return null;
    return locked.size === 2 ? 'ALL' : [...locked][0];
  }

  lockStatistics(owner: string, tableName: string, stattype: 'ALL' | 'DATA' | 'CACHE'): void {
    const key = `${owner.toUpperCase()}.${tableName.toUpperCase()}`;
    const locked = this.lockedStatistics.get(key) ?? new Set<'DATA' | 'CACHE'>();
    for (const kind of stattype === 'ALL' ? (['DATA', 'CACHE'] as const) : [stattype]) locked.add(kind);
    this.lockedStatistics.set(key, locked);
  }

  unlockStatistics(owner: string, tableName: string, stattype: 'ALL' | 'DATA' | 'CACHE'): void {
    const key = `${owner.toUpperCase()}.${tableName.toUpperCase()}`;
    const locked = this.lockedStatistics.get(key);
    if (locked === undefined) return;
    for (const kind of stattype === 'ALL' ? (['DATA', 'CACHE'] as const) : [stattype]) locked.delete(kind);
    if (locked.size === 0) this.lockedStatistics.delete(key);
  }

  // ── DBMS_STATS surface ─────────────────────────────────────────

  private indexedPositions(idx: IndexMeta, meta: TableMeta): number[] {
    return idx.columns.map((column, position) => {
      const words = (idx.expressions?.[position] ?? column).toUpperCase().match(/[A-Z][\w$#]*/g) ?? [];
      return meta.columns.findIndex((candidate) => words.some((word) => word === candidate.name.toUpperCase()));
    });
  }

  rowLengthOf(ownerIn: string, tableIn: string, sampledRows: number): number | undefined {
    const [owner, table] = [ownerIn.toUpperCase(), tableIn.toUpperCase()];
    const meta = this.storage.getTableMeta(owner, table);
    if (meta === undefined) return undefined;
    const rows = this.storage.getRows(owner, table).slice(0, sampledRows);
    if (rows.length === 0) return 0;
    const total = meta.columns.reduce((sum, column, at) => sum + storedBytesOf(rows, at, column.dataType.name), 0);
    return Math.round(total / rows.length);
  }

  measureColumn(ownerIn: string, tableIn: string, column: string): ColumnStatistics | null {
    const [owner, table] = [ownerIn.toUpperCase(), tableIn.toUpperCase()];
    const meta = this.storage.getTableMeta(owner, table);
    const position = meta?.columns.findIndex((candidate) => candidate.name.toUpperCase() === column.toUpperCase()) ?? -1;
    if (meta === undefined || position < 0) return null;
    return this.columnStatisticsOf(owner, table, meta.columns[position], this.storage.getRows(owner, table).map((row) => row[position]), hostNowDate(), 1);
  }

  measureIndex(ownerIn: string, tableIn: string, idx: IndexMeta): IndexStatistics | null {
    const [owner, table] = [ownerIn.toUpperCase(), tableIn.toUpperCase()];
    const meta = this.storage.getTableMeta(owner, table);
    if (meta === undefined) return null;
    const rows = this.storage.getRows(owner, table);
    return this.indexStatisticsOf(indexOwnerOf(idx, owner), idx, meta, rows, this.rowLengthOf(owner, table, rows.length) ?? 0, hostNowDate(), 1);
  }

  private indexStatisticsOf(
    owner: string, idx: IndexMeta, meta: TableMeta, rows: readonly StorageRow[], avgRowLen: number, now: Date, sampleRatio: number,
  ): IndexStatistics {
    const colIndices = this.indexedPositions(idx, meta);
    const distinctKeys = idx.unique ? rows.length : Math.max(1, distinctKeysOf(rows, colIndices));
    const keyLength = rows.length === 0 ? 0 : colIndices.reduce((sum, ci) => sum + (ci < 0 ? 0 : storedBytesOf(rows, ci, meta.columns[ci].dataType.name) / rows.length), 0);
    const leafBlocks = indexLeafBlocks(rows.length, keyLength);
    const bLevel = leafBlocks <= 1 ? 0 : Math.ceil(Math.log(leafBlocks) / Math.log(320));
    const avgLeafBlocksPerKey = Math.max(1, Math.round(leafBlocks / distinctKeys));
    const perBlock = rowsPerBlock(avgRowLen);
    const dataBlocks = Math.max(1, Math.ceil(rows.length / perBlock));
    const avgDataBlocksPerKey = Math.max(1, Math.round(dataBlocks / distinctKeys));
    const inKeyOrder = rows.map((_row, at) => at).sort((left, right) => compareRowsOn(colIndices, rows[left], rows[right]));
    const blockOf = (place: number): number => Math.floor(inKeyOrder[place] / perBlock);
    let clusterFactor = rows.length > 0 ? 1 : 0;
    for (let i = 1; i < inKeyOrder.length; i++) {
      if (blockOf(i) !== blockOf(i - 1)) clusterFactor++;
    }
    return new IndexStatistics(
      owner, idx.name, meta.name.toUpperCase(), bLevel, leafBlocks, distinctKeys, avgLeafBlocksPerKey, avgDataBlocksPerKey,
      idx.bitmap === true ? distinctKeys : clusterFactor, idx.bitmap === true ? distinctKeys : rows.length, Math.max(1, Math.floor((idx.bitmap === true ? distinctKeys : rows.length) * sampleRatio)), now,
    );
  }

  private columnStatisticsOf(
    owner: string, tableName: string, c: { name: string; dataType: { name: string; baseType: string } }, values: readonly CellValue[], now: Date, sampleRatio: number, analyzed: boolean = false,
  ): ColumnStatistics {
    const non = values.filter(v => v !== null && v !== undefined);
    const distinct = new Set(non.map(v => String(v))).size;
    const ordered = [...non].sort(compareColumnValues);
    const encoded = (value: CellValue | undefined): string => (value === undefined ? '' : columnStatisticsInternalHex(value, c.dataType.baseType));
    const avgColLen = Math.ceil(averageStoredLength(non, c.dataType.name));
    return new ColumnStatistics(
      owner, tableName, c.name.toUpperCase(), distinct, values.length - non.length, 1,
      distinct === 0 ? 0 : Math.round(1e9 / distinct) / 1e9, avgColLen,
      encoded(ordered[0]), encoded(ordered[ordered.length - 1]), 'NONE', now, Math.max(1, Math.floor(non.length * sampleRatio)), analyzed,
      ordered.length === 0 ? undefined : [ordered[0], ordered[ordered.length - 1]],
    );
  }

  externalRows: (table: TableMeta) => StorageRow[] = () => [];

  private rowsOf(table: TableMeta): StorageRow[] {
    return table.external === undefined ? this.storage.getRows(table.schema, table.name) : this.externalRows(table);
  }

  /** Gather stats for one table. Walks the row set + columns to
   *  compute NUM_ROWS / NUM_DISTINCT / NUM_NULLS / AVG_COL_LEN. */
  gatherTableStats(ownerIn: string, tableIn: string, sampleRatio: number = 1.0, methodOptIn: string | undefined = undefined, analyze: boolean = false, cascadeIn: boolean | undefined = undefined): boolean {
    const owner = ownerIn.toUpperCase();
    const tableName = tableIn.toUpperCase();
    const meta = this.storage.getTableMeta(owner, tableName);
    if (!meta) return false;
    const methodOpt = methodOptIn || (analyze ? undefined : this.preferences.read('METHOD_OPT', owner, tableName));
    const cascade = cascadeIn ?? (analyze || this.preferences.read('CASCADE', owner, tableName) !== 'FALSE');
    const rows = this.rowsOf(meta);
    const now = hostNowDate();
    this.modifications.delete(`${owner}.${tableName}`);
    let avgRowLen = 0;

    // Per-column stats.
    for (let ci = 0; ci < meta.columns.length; ci++) {
      const c = meta.columns[ci];
      const values = rows.map(r => r[ci]);
      const stats = this.columnStatisticsOf(owner, tableName, c, values, now, sampleRatio, analyze);
      avgRowLen += Math.round(averageStoredLength(values, c.dataType.name));
      const present = values.filter(v => v !== null && v !== undefined).sort(compareColumnValues);
      const low = present.length === 0 ? '' : String(present[0]);
      const high = present.length === 0 ? '' : String(present[present.length - 1]);
      this.columnStats.set(`${owner}.${tableName}.${c.name}`, stats);
      // Drop stale histogram buckets for this column, then re-fill.
      this.histogramBuckets = this.histogramBuckets.filter(b =>
        !(b.owner === owner && b.tableName === tableName && b.columnName === c.name.toUpperCase()));
      const size = analyze ? 1 : histogramSizeFor(methodOpt, c.name, meta.columns.map(column => column.name), this.storage.getIndexes(owner, tableName).flatMap(index => index.columns),
        { used: this.columnsUsed.has(`${owner}.${tableName}.${c.name.toUpperCase()}`), deserved: () => deservesHistogram(values) });
      const built = size > 1 ? buildHistogram(values, size) : null;
      if (built !== null) {
        this.columnStats.set(`${owner}.${tableName}.${c.name}`, new ColumnStatistics(
          stats.owner, stats.tableName, stats.columnName, stats.numDistinct, stats.numNulls, built.buckets.length,
          built.kind === 'FREQUENCY' ? Number((1 / (2 * Math.max(1, values.length - stats.numNulls))).toPrecision(15)) : stats.density, stats.avgColLen,
          stats.lowValue, stats.highValue, built.kind, stats.lastAnalyzed, stats.sampleSize, stats.analyzed, stats.bounds,
        ));
        for (const bucket of built.buckets) this.histogramBuckets.push(new HistogramBucket(owner, tableName, c.name.toUpperCase(), bucket.endpoint, bucket.value, bucket.value));
      } else if (stats.numNulls < values.length) {
        this.histogramBuckets.push(new HistogramBucket(owner, tableName, c.name.toUpperCase(), 0, low, ''));
        this.histogramBuckets.push(new HistogramBucket(owner, tableName, c.name.toUpperCase(), 1, high, ''));
      }
    }
    const peakRows = Math.max(meta.peakRowCount ?? 0, rows.length);
    const { empty, formatted: blocks, filled } = footprintOf(this.storage, meta, peakRows, avgRowLen);
    const analyzedRowLen = analyze ? avgRowLen + 3 : avgRowLen;
    const previous = this.tableStats.get(`${owner}.${tableName}`);
    const emptyBlocks = analyze ? empty : previous?.emptyBlocks ?? 0;
    const averageSpace = analyze ? (filled > 0 ? Math.round(8192 - BLOCK_HEADER_BYTES - (rows.length * (analyzedRowLen + ROW_SLOT_BYTES)) / filled) : 0) : previous?.avgSpace ?? 0;
    this.partitionStats.delete(`${owner}.${tableName}`);
    this.partitionColumnStats.delete(`${owner}.${tableName}`);
    if (meta.partitioning) {
      const counts = new Map<number, number>();
      for (const row of rows) {
        const position = locatePartition(meta, row);
        counts.set(position, (counts.get(position) ?? 0) + 1);
      }
      this.partitionColumnStats.set(`${owner}.${tableName}`, meta.partitioning.partitions.flatMap((partition, position) => {
        const inPartition = rows.filter(row => locatePartition(meta, row) === position);
        return meta.columns.map((c, ci) => ({
          partitionName: partition.name, position: position + 1,
          stats: this.columnStatisticsOf(owner, tableName, c, inPartition.map(r => r[ci]), now, sampleRatio),
        }));
      }));
      this.partitionStats.set(`${owner}.${tableName}`, meta.partitioning.partitions.map((partition, position) => {
        const count = counts.get(position) ?? 0;
        const created = count > 0 || partition.segmentCreated === true;
        const extents = created ? allocatePartitionExtents(tableHighWaterBlocks(count, avgRowLen)) : [];
        return {
          owner, tableName, partitionName: partition.name, position: position + 1, numRows: count,
          blocks: extents.reduce((sum, b) => sum + b, 0) - extents.length * PARTITION_EXTENT_OVERHEAD_BLOCKS,
          avgRowLen: count > 0 ? avgRowLen : 0, sampleSize: count, lastAnalyzed: now,
        };
      }));
    }
    this.tableStats.set(`${owner}.${tableName}`, new TableStatistics(
      owner, tableName, rows.length, blocks, emptyBlocks, averageSpace, 0,
      analyzedRowLen, Math.max(1, Math.floor(rows.length * sampleRatio)), now, false,
    ));

    // Per-index stats — real cost-model heuristics rather than constants.
    for (const idx of cascade ? this.storage.getIndexes(owner, tableName) : []) {
      const indexOwner = indexOwnerOf(idx, owner);
      const whole = this.indexStatisticsOf(indexOwner, idx, meta, rows, avgRowLen, now, sampleRatio);
      this.partitionIndexStats.delete(`${indexOwner}.${idx.name}`);
      if (idx.local && meta.partitioning) {
        const parts = meta.partitioning.partitions.map((partition, position) => ({
          partitionName: partition.name, position: position + 1,
          stats: this.indexStatisticsOf(indexOwner, idx, meta, rows.filter(row => locatePartition(meta, row) === position), avgRowLen, now, sampleRatio),
        }));
        this.partitionIndexStats.set(`${indexOwner}.${idx.name}`, parts);
        const leafBlocks = parts.reduce((sum, p) => sum + p.stats.leafBlocks, 0);
        this.indexStats.set(`${indexOwner}.${idx.name}`, new IndexStatistics(
          indexOwner, idx.name, tableName, Math.max(...parts.map(p => p.stats.bLevel)), leafBlocks, whole.distinctKeys,
          Math.max(1, Math.round(leafBlocks / whole.distinctKeys)), whole.avgDataBlocksPerKey,
          parts.reduce((sum, p) => sum + p.stats.clusterFactor, 0), whole.numRows, whole.sampleSize, now,
        ));
        continue;
      }
      this.indexStats.set(`${indexOwner}.${idx.name}`, whole);
    }
    return true;
  }

  /** Gather stats for every table in a schema. */
  gatherIndexStats(ownerIn: string, indexName: string): void {
    const owner = ownerIn.toUpperCase();
    const idx = this.storage.getIndexes(owner).find(candidate => candidate.name === indexName.toUpperCase());
    const tableOwner = idx === undefined ? owner : indexedTableSchemaOf(idx, owner);
    const meta = idx === undefined ? undefined : this.storage.getTableMeta(tableOwner, idx.tableName.toUpperCase());
    if (idx === undefined || meta === undefined || idx.local || meta.partitioning) return;
    const rows = this.storage.getRows(tableOwner, meta.name);
    const now = hostNowDate();
    const avgRowLen = meta.columns.reduce((sum, column, index) => sum + Math.round(averageStoredLength(rows.map(row => row[index]), column.dataType.name)), 0);
    this.indexStats.set(`${owner}.${idx.name}`, this.indexStatisticsOf(owner, idx, meta, rows, avgRowLen, now, 1));
  }

  gatherClusterIndexStats(owner: string, cluster: ClusterMeta, index: IndexMeta, keys: readonly StorageRow[]): void {
    const shape = { schema: cluster.schema, name: cluster.name, columns: cluster.columns.map((column, ordinalPosition) => ({ ...column, ordinalPosition })), constraints: [] } as unknown as TableMeta;
    this.indexStats.set(`${owner}.${index.name}`, this.indexStatisticsOf(owner, index, shape, keys, 0, hostNowDate(), 1));
  }

  private rekeyed<V>(entries: ReadonlyMap<string, V>, from: string, to: string): Map<string, V> {
    return new Map([...entries].map(([key, held]) => [key === from ? to : key.startsWith(`${from}.`) ? `${to}${key.slice(from.length)}` : key, held]));
  }

  renameTable(ownerIn: string, oldIn: string, newIn: string): void {
    const owner = ownerIn.toUpperCase(), oldName = oldIn.toUpperCase(), newName = newIn.toUpperCase();
    const [from, to] = [`${owner}.${oldName}`, `${owner}.${newName}`];
    const renamed = <T extends { owner: string; tableName: string }>(held: T): T =>
      (held.owner === owner && held.tableName === oldName ? Object.assign(Object.create(Object.getPrototypeOf(held) as object) as T, held, { tableName: newName }) : held);
    const move = <T extends { owner: string; tableName: string }>(entries: ReadonlyMap<string, T>): Map<string, T> =>
      new Map([...this.rekeyed(entries, from, to)].map(([key, held]) => [key, renamed(held)]));
    this.tableStats = move(this.tableStats);
    this.columnStats = move(this.columnStats);
    this.indexStats = new Map([...this.indexStats].map(([key, held]) => [key, renamed(held)]));
    this.histogramBuckets = this.histogramBuckets.map(renamed);
    this.modifications = this.rekeyed(this.modifications, from, to);
    this.partitionStats = this.rekeyed(this.partitionStats, from, to);
    this.partitionColumnStats = this.rekeyed(this.partitionColumnStats, from, to);
    this.lockedStatistics = this.rekeyed(this.lockedStatistics, from, to);
    this.preferences.renameTable(owner, oldName, newName);
  }

  forgetTable(owner: string, table: string): void {
    const key = `${owner.toUpperCase()}.${table.toUpperCase()}`;
    this.deleteTableStats(owner, table);
    this.modifications.delete(key);
    this.lockedStatistics.delete(key);
    this.preferences.forgetTable(owner, table);
  }

  deleteColumnStats(ownerIn: string, tableIn: string, columnIn: string): void {
    const owner = ownerIn.toUpperCase(), table = tableIn.toUpperCase(), column = columnIn.toUpperCase();
    this.columnStats.delete(`${owner}.${table}.${column}`);
    this.histogramBuckets = this.histogramBuckets.filter(bucket => !(bucket.owner === owner && bucket.tableName === table && bucket.columnName === column));
  }

  private wantedBy(options: string, owner: string, table: string): boolean {
    if (!/^GATHER (?:STALE|EMPTY|AUTO)$/.test(options)) return true;
    const missing = this.getTableStats(owner, table) === undefined;
    return options === 'GATHER EMPTY' ? missing : options === 'GATHER STALE' ? this.isStale(owner, table) : missing || this.isStale(owner, table);
  }

  gatherSchemaStats(schema: string, methodOpt: string | undefined = undefined, cascade: boolean | undefined = undefined, options: string = 'GATHER'): number {
    const upper = schema.toUpperCase();
    let n = 0;
    for (const t of this.storage.getAllTables()) {
      if (t.schema.toUpperCase() !== upper || this.lockedStattype(t.schema, t.name) !== null) continue;
      if (this.wantedBy(options, t.schema, t.name) && this.gatherTableStats(t.schema, t.name, 1.0, methodOpt, false, cascade)) n++;
    }
    return n;
  }

  /** DBMS_STATS.DELETE_TABLE_STATS — wipe stats for a table. */
  deleteTableStats(owner: string, tableName: string): void {
    const o = owner.toUpperCase(), t = tableName.toUpperCase();
    this.tableStats.delete(`${o}.${t}`);
    this.partitionStats.delete(`${o}.${t}`);
    this.partitionColumnStats.delete(`${o}.${t}`);
    for (const k of [...this.columnStats.keys()]) {
      if (k.startsWith(`${o}.${t}.`)) this.columnStats.delete(k);
    }
    this.histogramBuckets = this.histogramBuckets.filter(b =>
      !(b.owner === o && b.tableName === t));
    for (const k of [...this.indexStats.keys()]) {
      const s = this.indexStats.get(k);
      if (s && s.owner === o && s.tableName === t) { this.indexStats.delete(k); this.partitionIndexStats.delete(k); }
    }
  }

  unloadTableStatistics(ownerIn: string, tableIn: string): UnloadedStatistics | null {
    const owner = ownerIn.toUpperCase(), table = tableIn.toUpperCase();
    const own = (entry: { owner: string; tableName: string }): boolean => entry.owner === owner && entry.tableName === table;
    const tableStatistics = this.getTableStats(owner, table);
    if (tableStatistics === undefined || this.partitionStats.has(`${owner}.${table}`)) return null;
    return {
      table: tableStatistics,
      columns: this.getAllColumnStats().filter(own),
      indexes: this.getAllIndexStats().filter(own),
      histograms: this.histogramBuckets.filter(own),
    };
  }

  loadTableStatistics(ownerIn: string, tableIn: string, unloaded: UnloadedStatistics): void {
    const owner = ownerIn.toUpperCase(), tableName = tableIn.toUpperCase();
    this.deleteTableStats(owner, tableName);
    const revive = <T extends object>(prototype: T, raw: T): T =>
      Object.assign(Object.create(prototype) as T, raw, { owner, tableName }, 'lastAnalyzed' in raw ? { lastAnalyzed: new Date(raw.lastAnalyzed as Date | string) } : {});
    this.tableStats.set(`${owner}.${tableName}`, revive(TableStatistics.prototype, unloaded.table));
    for (const column of unloaded.columns) this.columnStats.set(`${owner}.${tableName}.${column.columnName}`, revive(ColumnStatistics.prototype, column));
    for (const index of unloaded.indexes) this.indexStats.set(`${owner}.${index.indexName}`, revive(IndexStatistics.prototype, index));
    this.histogramBuckets.push(...unloaded.histograms.map(bucket => revive(HistogramBucket.prototype, bucket)));
  }

  /** DBMS_STATS.DELETE_INDEX_STATS — wipe stats for a single index. */
  deleteIndexStats(owner: string, indexName: string): void {
    const o = owner.toUpperCase(), i = indexName.toUpperCase();
    this.indexStats.delete(`${o}.${i}`);
  }

  recordModification(owner: string, table: string, operation: 'INSERT' | 'UPDATE' | 'DELETE', rows: number): void {
    if (rows <= 0) return;
    const key = `${owner.toUpperCase()}.${table.toUpperCase()}`;
    const entry = this.modifications.get(key) ?? { inserts: 0, updates: 0, deletes: 0, timestamp: hostNowDate() };
    if (operation === 'INSERT') entry.inserts += rows;
    else if (operation === 'UPDATE') entry.updates += rows;
    else entry.deletes += rows;
    entry.timestamp = hostNowDate();
    this.modifications.set(key, entry);
  }

  getModifications(): ReadonlyMap<string, TableModifications> { return this.modifications; }

  isStale(owner: string, table: string): boolean {
    return (this.modifiedShare(owner, table) ?? 0) > Number(this.preferences.read('STALE_PERCENT', owner, table)) / 100;
  }

  modifiedShare(owner: string, table: string): number | null {
    const key = `${owner.toUpperCase()}.${table.toUpperCase()}`;
    const stats = this.tableStats.get(key);
    if (stats === undefined) return null;
    const changed = this.modifications.get(key);
    if (changed === undefined) return 0;
    const rows = changed.inserts + changed.updates + changed.deletes;
    return rows === 0 ? 0 : rows / stats.numRows;
  }

  // ── Read APIs (consumed by views) ────────────────────────────────

  getPartitionIndexStats(owner: string, indexName: string): readonly { partitionName: string; position: number; stats: IndexStatistics }[] {
    return this.partitionIndexStats.get(`${owner.toUpperCase()}.${indexName.toUpperCase()}`) ?? [];
  }

  getPartitionColumnStats(owner: string, table: string): readonly { partitionName: string; position: number; stats: ColumnStatistics }[] {
    return this.partitionColumnStats.get(`${owner.toUpperCase()}.${table.toUpperCase()}`) ?? [];
  }

  getPartitionStats(owner: string, table: string): readonly PartitionStatistics[] {
    return this.partitionStats.get(`${owner.toUpperCase()}.${table.toUpperCase()}`) ?? [];
  }

  getTableStats(owner: string, table: string): TableStatistics | undefined {
    return this.tableStats.get(`${owner.toUpperCase()}.${table.toUpperCase()}`);
  }
  getColumnStats(owner: string, table: string, column: string): ColumnStatistics | undefined {
    return this.columnStats.get(`${owner.toUpperCase()}.${table.toUpperCase()}.${column}`);
  }

  getIndexStats(owner: string, indexName: string): IndexStatistics | undefined {
    return this.indexStats.get(`${owner.toUpperCase()}.${indexName.toUpperCase()}`);
  }

  getAllTableStats(): TableStatistics[] { return [...this.tableStats.values()]; }
  getAllColumnStats(): ColumnStatistics[] { return [...this.columnStats.values()]; }
  getAllHistogramBuckets(): HistogramBucket[] { return this.histogramBuckets; }
  getAllIndexStats(): IndexStatistics[] { return [...this.indexStats.values()]; }
}
