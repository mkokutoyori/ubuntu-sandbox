import { indexOwnerOf, type IndexMeta, type TableMeta } from '../../engine/storage/BaseStorage';
import type { OracleStorage } from '../OracleStorage';
import type { OracleInstance } from '../OracleInstance';
import type { ColumnStatistics, IndexStatistics } from '../statistics/StatisticsManager';
import { assumedLeafBlocks, tableDataBlocks, tableFootprint } from '../storage/BlockModel';
import { scalarOfCell, type Scalar } from './PlanConstant';
import { indexedKeyText } from './PredicateText';

const UNKNOWN_TABLE_ROWS = 1000;
const EXTERNAL_TABLE_BYTES = 250 * 8168;
const EXTERNAL_TABLE_BLOCKS = 1250;
const UNKNOWN_ROW_LENGTH = 100;
const SAMPLED_ROWS = 500;
const MOST_SAMPLED_VALUES = 254;
const DECLARED_LENGTHS: Readonly<Record<string, number>> = { NUMBER: 13, DATE: 9, TIMESTAMP: 13, CLOB: 2002, BLOB: 2002, ROWID: 10 };

export interface TableEstimate {
  readonly rows: number;
  readonly blocks: number;
  readonly rowLength: number;
}

export interface ColumnEstimate {
  readonly distinct: number;
  readonly nullFraction: number;
  readonly range: readonly [lowest: Scalar, highest: Scalar] | null;
  readonly length: number;
  readonly frequencies: ReadonlyMap<string, number> | null;
  readonly sampled: boolean;
}

export interface IndexEstimate {
  readonly owner: string;
  readonly name: string;
  readonly columns: readonly string[];
  readonly unique: boolean;
  readonly gathered: boolean;
  readonly levels: number;
  readonly leafBlocks: number;
  readonly clustering: number;
  readonly distinctKeys: number;
  readonly expressionsMeasured: boolean;
  readonly assumed?: boolean;
}

export interface AssumedIndex {
  readonly schema: string;
  readonly table: string;
  readonly index: IndexEstimate;
}

interface LiveMeasures {
  readonly rows: number;
  readonly columns: Map<string, ColumnStatistics>;
  readonly indexes: Map<string, IndexStatistics>;
  readonly shares: Map<string, ReadonlyMap<string, number> | null>;
  rowLength?: number;
}

function declaredLength(column: TableMeta['columns'][number]): number {
  const { baseType, precision } = column.dataType as { baseType: string; precision?: number };
  const known = DECLARED_LENGTHS[baseType.toUpperCase()];
  if (known !== undefined) return known;
  return /CHAR|RAW/i.test(baseType) ? Math.floor((precision ?? 1) / 2) + 2 : 13;
}

function rangeOf({ bounds }: ColumnStatistics, baseType: string): ColumnEstimate['range'] {
  if (bounds === undefined) return null;
  const isDate = /^(?:DATE|TIMESTAMP)/i.test(baseType);
  const [lowest, highest] = [scalarOfCell(bounds[0], isDate), scalarOfCell(bounds[1], isDate)];
  return lowest === null || highest === null ? null : [lowest, highest];
}

export class OptimizerStatistics {
  private readonly live = new WeakMap<TableMeta, LiveMeasures>();
  private assumed: readonly AssumedIndex[] = [];

  constructor(private readonly storage: OracleStorage, private readonly instance: OracleInstance) {}

  table(schema: string, name: string): TableEstimate {
    const gathered = this.instance.statistics?.getTableStats(schema, name);
    if (gathered !== undefined) return { rows: gathered.numRows, blocks: gathered.blocks, rowLength: gathered.avgRowLen };
    const meta = this.storage.getTableMeta(schema, name);
    if (meta === undefined) return { rows: UNKNOWN_TABLE_ROWS, blocks: tableDataBlocks(UNKNOWN_TABLE_ROWS, UNKNOWN_ROW_LENGTH), rowLength: UNKNOWN_ROW_LENGTH };
    const rows = meta.rowCount ?? 0;
    const rowLength = meta.columns.reduce((sum, column) => sum + declaredLength(column), 0);
    const peak = Math.max(rows, meta.peakRowCount ?? 0);
    if (meta.external !== undefined) return { rows: Math.floor(EXTERNAL_TABLE_BYTES / Math.max(1, rowLength)), blocks: EXTERNAL_TABLE_BLOCKS, rowLength };
    return { rows, blocks: tableFootprint(peak, this.sampledRowLength(schema, meta), meta.directlyLoadedRows === peak).formatted, rowLength };
  }

  column(schema: string, table: string, column: string): ColumnEstimate | null {
    const meta = this.storage.getTableMeta(schema, table);
    const position = meta?.columns.findIndex(candidate => candidate.name.toUpperCase() === column) ?? -1;
    if (meta === undefined || position < 0) return null;
    const statistics = this.instance.statistics;
    const gathered = statistics?.getTableStats(schema, table) !== undefined;
    const measured = (gathered ? statistics?.getColumnStats(schema, table, column) : undefined) ?? this.measuredColumn(schema, meta, position);
    if (measured === null) return null;
    const rows = this.table(schema, table).rows;
    return {
      distinct: Math.max(1, measured.numDistinct),
      nullFraction: rows === 0 ? 0 : Math.min(1, measured.numNulls / rows),
      range: rangeOf(measured, meta.columns[position].dataType.baseType),
      length: gathered ? measured.avgColLen : declaredLength(meta.columns[position]),
      frequencies: !gathered ? this.sampledShares(schema, meta, position) : measured.histogram === 'FREQUENCY' ? this.frequencies(measured) : null,
      sampled: !gathered,
    };
  }

  typeOf(schema: string, table: string, column: string): string {
    return this.storage.getTableMeta(schema, table)?.columns.find(({ name }) => name.toUpperCase() === column)?.dataType.name.toUpperCase() ?? '';
  }

  rowLength(schema: string, table: string): number | null {
    return this.instance.statistics?.getTableStats(schema, table)?.avgRowLen ?? null;
  }

  noteUse(schema: string, table: string, column: string): void {
    if (this.storage.getTableMeta(schema, table) !== undefined) this.instance.statistics?.noteColumnUse(schema, table, column);
  }

  isMandatory(schema: string, table: string, column: string): boolean {
    const meta = this.storage.getTableMeta(schema, table);
    return meta?.columns.find(candidate => candidate.name.toUpperCase() === column)?.dataType.nullable === false
      || meta?.constraints.some(constraint => constraint.type === 'PRIMARY_KEY' && constraint.columns.some(name => name.toUpperCase() === column)) === true;
  }

  usableIndexes(schema: string, table: string): IndexEstimate[] {
    return this.storage.getIndexes(schema, table)
      .filter(index => index.visible !== false && index.unusable !== true && index.columns.length > 0)
      .map(index => this.index(schema, table, index))
      .concat(this.assumed.filter(candidate => candidate.schema === schema && candidate.table === table).map(({ index }) => index));
  }

  assuming<T>(indexes: readonly AssumedIndex[], run: () => T): T {
    const outer = this.assumed;
    this.assumed = indexes;
    try {
      return run();
    } finally {
      this.assumed = outer;
    }
  }

  assumedIndex(schema: string, table: string, key: readonly { readonly name: string; readonly expression: string | null }[], name: string): IndexEstimate | null {
    const index: IndexMeta = {
      name, owner: schema, tableSchema: schema, tableName: table, unique: false,
      columns: key.map(column => column.expression ?? column.name),
      ...(key.some(({ expression }) => expression !== null) ? { expressions: key.map(({ expression }) => expression) } : {}),
    };
    const measured = this.instance.statistics?.measureIndex(schema, table, index) ?? null;
    if (measured === null) return null;
    return {
      owner: schema, name, unique: false, columns: index.columns.map(indexedKeyText), gathered: false, levels: measured.bLevel,
      leafBlocks: assumedLeafBlocks(this.table(schema, table).rows, key.map(({ name: column }) => this.column(schema, table, column)?.length ?? 0)),
      clustering: measured.clusterFactor, distinctKeys: this.assumedKeys(schema, table, key.map(({ name: column }) => column), measured.distinctKeys), expressionsMeasured: false, assumed: true,
    };
  }

  private assumedKeys(schema: string, table: string, columns: readonly string[], measured: number): number {
    if (columns.length === 1) return Math.max(1, measured);
    const combined = columns.reduce((keys, column) => keys * (this.column(schema, table, column)?.distinct ?? 1), 1) / Math.SQRT2 ** (columns.length - 1);
    return Math.max(1, Math.min(this.table(schema, table).rows, combined));
  }

  holds(schema: string, table: string): boolean {
    return this.storage.getTableMeta(schema, table) !== undefined;
  }

  modifiedShare(schema: string, table: string): number | null {
    return this.instance.statistics?.modifiedShare(schema, table) ?? null;
  }

  index(schema: string, table: string, index: IndexMeta): IndexEstimate {
    const owner = indexOwnerOf(index, schema);
    const gathered = this.instance.statistics?.getIndexStats(owner, index.name);
    const measured = gathered ?? this.measuredIndex(schema, table, index);
    const tableStatistics = this.instance.statistics?.getTableStats(schema, table);
    return {
      owner, name: index.name, unique: index.unique,
      columns: index.columns.map((column, position) => indexedKeyText(index.expressions?.[position] ?? column)),
      gathered: (gathered ?? null) !== null, levels: measured?.bLevel ?? 0, leafBlocks: measured?.leafBlocks ?? 1, clustering: measured?.clusterFactor ?? 1,
      distinctKeys: Math.max(1, measured?.distinctKeys ?? 1),
      expressionsMeasured: measured !== null && tableStatistics !== undefined && tableStatistics.lastAnalyzed.getTime() >= measured.lastAnalyzed.getTime(),
    };
  }

  private frequencies(column: ColumnStatistics): Map<string, number> {
    const buckets = (this.instance.statistics?.getAllHistogramBuckets() ?? [])
      .filter(bucket => bucket.owner === column.owner && bucket.tableName === column.tableName && bucket.columnName === column.columnName);
    const total = buckets[buckets.length - 1]?.endpointNumber ?? 1;
    const shares = new Map<string, number>();
    let before = 0;
    for (const { endpointValue, endpointNumber } of buckets) {
      shares.set(endpointValue, (endpointNumber - before) / total);
      before = endpointNumber;
    }
    return shares;
  }

  private sampledShares(schema: string, meta: TableMeta, position: number): ReadonlyMap<string, number> | null {
    const { shares } = this.measuresOf(meta);
    const name = meta.columns[position].name.toUpperCase();
    const known = shares.get(name);
    if (known !== undefined) return known;
    const rows = this.storage.getRows(schema, meta.name);
    const counts = new Map<string, number>();
    for (const row of rows) {
      if (row[position] === null) continue;
      const text = String(row[position]);
      counts.set(text, (counts.get(text) ?? 0) + 1);
      if (counts.size > MOST_SAMPLED_VALUES) break;
    }
    const measured = counts.size > MOST_SAMPLED_VALUES ? null : new Map([...counts].map(([text, count]) => [text, count / rows.length]));
    shares.set(name, measured);
    return measured;
  }

  private sampledRowLength(schema: string, meta: TableMeta): number {
    const measures = this.measuresOf(meta);
    measures.rowLength ??= this.instance.statistics?.rowLengthOf(schema, meta.name, SAMPLED_ROWS);
    return measures.rowLength ?? UNKNOWN_ROW_LENGTH;
  }

  private measuresOf(meta: TableMeta): LiveMeasures {
    const known = this.live.get(meta);
    if (known !== undefined && known.rows === meta.rowCount) return known;
    const fresh: LiveMeasures = { rows: meta.rowCount ?? 0, columns: new Map(), indexes: new Map(), shares: new Map() };
    this.live.set(meta, fresh);
    return fresh;
  }

  private measuredColumn(schema: string, meta: TableMeta, position: number): ColumnStatistics | null {
    const { columns } = this.measuresOf(meta);
    const name = meta.columns[position].name.toUpperCase();
    const known = columns.get(name);
    if (known !== undefined) return known;
    const measured = this.instance.statistics?.measureColumn(schema, meta.name, name) ?? null;
    if (measured !== null) columns.set(name, measured);
    return measured;
  }

  private measuredIndex(schema: string, table: string, index: IndexMeta): IndexStatistics | null {
    const meta = this.storage.getTableMeta(schema, table);
    if (meta === undefined) return null;
    const { indexes } = this.measuresOf(meta);
    const known = indexes.get(index.name);
    if (known !== undefined) return known;
    const measured = this.instance.statistics?.measureIndex(schema, meta.name, index) ?? null;
    if (measured !== null) indexes.set(index.name, measured);
    return measured;
  }
}
