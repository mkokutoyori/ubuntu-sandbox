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



import type { CellValue, IndexMeta, StorageRow, TableMeta } from '../../engine/storage/BaseStorage';
import type { OracleStorage } from '../OracleStorage';
import { hostNowDate } from '../time/OracleHostClock';
import { allocatePartitionExtents, indexLeafBlocks, rowsPerBlock, storedValueLength, tableHighWaterBlocks } from '../storage/BlockModel';
import { locatePartition } from '../partitioning/PartitionRouter';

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
  ) {}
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

export class StatisticsManager {
  private tableStats = new Map<string, TableStatistics>();
  private columnStats = new Map<string, ColumnStatistics>();
  private histogramBuckets: HistogramBucket[] = [];
  private indexStats = new Map<string, IndexStatistics>();
  private modifications = new Map<string, TableModifications>();
  private partitionStats = new Map<string, PartitionStatistics[]>();
  private partitionIndexStats = new Map<string, { partitionName: string; position: number; stats: IndexStatistics }[]>();
  private partitionColumnStats = new Map<string, { partitionName: string; position: number; stats: ColumnStatistics }[]>();

  constructor(private readonly storage: OracleStorage) {}

  // ── DBMS_STATS surface ─────────────────────────────────────────

  private indexStatisticsOf(
    owner: string, idx: IndexMeta, meta: TableMeta, rows: readonly StorageRow[], avgRowLen: number, now: Date, sampleRatio: number,
  ): IndexStatistics {
    const colIndices = idx.columns.map((cn) => meta.columns.findIndex((c) => c.name.toUpperCase() === cn.toUpperCase()));
    const keyTuples = rows.map((r) => colIndices.map((ci) => ci >= 0 ? String(r[ci] ?? '') : '').join('\x00'));
    const distinctKeys = idx.unique ? rows.length : Math.max(1, new Set(keyTuples).size);
    const keyLength = rows.length === 0 ? 0 : Math.round(rows.slice(0, 500).reduce((sum, r) => sum + colIndices.reduce((inner, ci) => inner + (ci >= 0 ? storedValueLength(r[ci], meta.columns[ci].dataType.baseType === 'DATE') : 0), 0), 0) / Math.min(rows.length, 500));
    const leafBlocks = indexLeafBlocks(rows.length, keyLength);
    const bLevel = leafBlocks <= 1 ? 0 : Math.ceil(Math.log(leafBlocks) / Math.log(320));
    const avgLeafBlocksPerKey = Math.max(1, Math.round(leafBlocks / distinctKeys));
    const perBlock = rowsPerBlock(avgRowLen);
    const dataBlocks = Math.max(1, Math.ceil(rows.length / perBlock));
    const avgDataBlocksPerKey = Math.max(1, Math.round(dataBlocks / distinctKeys));
    const indexed = keyTuples
      .map((k, i) => ({ k, block: Math.floor(i / perBlock) }))
      .sort((a, b) => {
        const na = Number(a.k), nb = Number(b.k);
        return Number.isNaN(na) || Number.isNaN(nb) ? a.k.localeCompare(b.k) : na - nb;
      });
    let clusterFactor = indexed.length > 0 ? 1 : 0;
    for (let i = 1; i < indexed.length; i++) {
      if (indexed[i].block !== indexed[i - 1].block) clusterFactor++;
    }
    return new IndexStatistics(
      owner, idx.name, meta.name.toUpperCase(), bLevel, leafBlocks, distinctKeys, avgLeafBlocksPerKey, avgDataBlocksPerKey,
      clusterFactor, rows.length, Math.max(1, Math.floor(rows.length * sampleRatio)), now,
    );
  }

  private columnStatisticsOf(
    owner: string, tableName: string, c: { name: string; dataType: { baseType: string } }, values: readonly CellValue[], now: Date, sampleRatio: number,
  ): ColumnStatistics {
    const non = values.filter(v => v !== null && v !== undefined);
    const distinct = new Set(non.map(v => String(v))).size;
    const sorted = non.map(v => String(v)).sort();
    const avgColLen = non.length === 0 ? 0
      : Math.max(1, Math.round(non.reduce<number>((sum, v) => sum + storedValueLength(v, c.dataType.baseType === 'DATE'), 0) / non.length));
    return new ColumnStatistics(
      owner, tableName, c.name.toUpperCase(), distinct, values.length - non.length, 1,
      distinct === 0 ? 0 : Math.round(1e9 / distinct) / 1e9, avgColLen,
      sorted[0] ?? '', sorted[sorted.length - 1] ?? '', 'NONE', now, Math.max(1, Math.floor(non.length * sampleRatio)),
    );
  }

  /** Gather stats for one table. Walks the row set + columns to
   *  compute NUM_ROWS / NUM_DISTINCT / NUM_NULLS / AVG_COL_LEN. */
  gatherTableStats(ownerIn: string, tableIn: string, sampleRatio: number = 1.0): boolean {
    const owner = ownerIn.toUpperCase();
    const tableName = tableIn.toUpperCase();
    const meta = this.storage.getTableMeta(owner, tableName);
    if (!meta) return false;
    const rows = this.storage.getRows(owner, tableName);
    const now = hostNowDate();
    this.modifications.delete(`${owner}.${tableName}`);
    let avgRowLen = 0;

    // Per-column stats.
    for (let ci = 0; ci < meta.columns.length; ci++) {
      const c = meta.columns[ci];
      const values = rows.map(r => r[ci]);
      const stats = this.columnStatisticsOf(owner, tableName, c, values, now, sampleRatio);
      avgRowLen += stats.avgColLen;
      const low = stats.lowValue;
      const high = stats.highValue;
      this.columnStats.set(`${owner}.${tableName}.${c.name}`, stats);
      // Drop stale histogram buckets for this column, then re-fill.
      this.histogramBuckets = this.histogramBuckets.filter(b =>
        !(b.owner === owner && b.tableName === tableName && b.columnName === c.name.toUpperCase()));
      if (stats.numNulls < values.length) {
        this.histogramBuckets.push(new HistogramBucket(owner, tableName, c.name.toUpperCase(), 0, low, low));
        this.histogramBuckets.push(new HistogramBucket(owner, tableName, c.name.toUpperCase(), 1, high, high));
      }
    }
    const peakRows = Math.max(meta.peakRowCount ?? 0, rows.length);
    const blocks = peakRows === 0 ? 0 : tableHighWaterBlocks(peakRows, avgRowLen);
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
      owner, tableName, rows.length, blocks, 0, 0, 0,
      avgRowLen, Math.max(1, Math.floor(rows.length * sampleRatio)), now, false,
    ));

    // Per-index stats — real cost-model heuristics rather than constants.
    for (const idx of this.storage.getIndexes(owner)) {
      if (idx.tableName.toUpperCase() !== tableName) continue;
      const whole = this.indexStatisticsOf(owner, idx, meta, rows, avgRowLen, now, sampleRatio);
      this.partitionIndexStats.delete(`${owner}.${idx.name}`);
      if (idx.local && meta.partitioning) {
        const parts = meta.partitioning.partitions.map((partition, position) => ({
          partitionName: partition.name, position: position + 1,
          stats: this.indexStatisticsOf(owner, idx, meta, rows.filter(row => locatePartition(meta, row) === position), avgRowLen, now, sampleRatio),
        }));
        this.partitionIndexStats.set(`${owner}.${idx.name}`, parts);
        const leafBlocks = parts.reduce((sum, p) => sum + p.stats.leafBlocks, 0);
        this.indexStats.set(`${owner}.${idx.name}`, new IndexStatistics(
          owner, idx.name, tableName, Math.max(...parts.map(p => p.stats.bLevel)), leafBlocks, whole.distinctKeys,
          Math.max(1, Math.round(leafBlocks / whole.distinctKeys)), whole.avgDataBlocksPerKey,
          parts.reduce((sum, p) => sum + p.stats.clusterFactor, 0), whole.numRows, whole.sampleSize, now,
        ));
        continue;
      }
      this.indexStats.set(`${owner}.${idx.name}`, whole);
    }
    return true;
  }

  /** Gather stats for every table in a schema. */
  gatherSchemaStats(schema: string): number {
    const upper = schema.toUpperCase();
    let n = 0;
    for (const t of this.storage.getAllTables()) {
      if (t.schema.toUpperCase() !== upper) continue;
      if (this.gatherTableStats(t.schema, t.name)) n++;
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
    const key = `${owner.toUpperCase()}.${table.toUpperCase()}`;
    const stats = this.tableStats.get(key);
    const changed = this.modifications.get(key);
    if (!stats || !changed) return false;
    return (changed.inserts + changed.updates + changed.deletes) > stats.numRows * 0.1;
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
  getAllTableStats(): TableStatistics[] { return [...this.tableStats.values()]; }
  getAllColumnStats(): ColumnStatistics[] { return [...this.columnStats.values()]; }
  getAllHistogramBuckets(): HistogramBucket[] { return this.histogramBuckets; }
  getAllIndexStats(): IndexStatistics[] { return [...this.indexStats.values()]; }
}
