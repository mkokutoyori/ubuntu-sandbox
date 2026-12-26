import { hiddenIndexColumns, indexColumnEntries } from '../indexes/IndexColumns';
import { queryResult } from '../../engine/executor/ResultSet';
import type { ColumnDataType } from '../../engine/catalog/DataType';
import type { ClusterMeta, ColumnMeta, TableMeta } from '../../engine/storage/BaseStorage';
import type { TypeRegistry } from '../metadata/TypeRegistry';
import { col } from './_columns';
import { registerView } from './registry';
import { MAXIMUM_TEXT_BYTES } from '../executor/ExpressionTypes';
import { ColumnLayout, type LaidColumn } from '../nested/ColumnLayout';
import { ownsSuppliedViews, suppliedObject, suppliedViewColumns } from './suppliedDictionary';

const FIXED_LENGTHS: Record<string, number> = {
  NUMBER: 22, FLOAT: 22, BINARY_INTEGER: 22, DATE: 7, TIMESTAMP: 11, 'TIMESTAMP WITH TIME ZONE': 13, 'TIMESTAMP WITH LOCAL TIME ZONE': 11, BINARY_DOUBLE: 8, BINARY_FLOAT: 4, CLOB: 4000, NCLOB: 4000, BLOB: 4000, LONG: 0, ROWID: 10, UROWID: 4000,
};

export function dataLengthOf(type: ColumnDataType): number | null {
  const name = type.name.toUpperCase();
  if (name === 'VARCHAR2' || name === 'CHAR' || name === 'NVARCHAR2' || name === 'NCHAR' || name === 'RAW') return type.precision === undefined ? null : type.charSemantics ? Math.min(MAXIMUM_TEXT_BYTES[name], type.precision * 4) : type.precision;
  if (name === 'CLOB' && type.precision !== undefined) return type.precision;
  return FIXED_LENGTHS[name] ?? null;
}

function isTimestamp(type: ColumnDataType): boolean {
  return type.name.toUpperCase().startsWith('TIMESTAMP');
}

function dataTypeTextOf(type: ColumnDataType): string {
  if (!isTimestamp(type)) return type.name.slice(type.name.lastIndexOf('.') + 1);
  const fraction = type.precision ?? 6;
  return type.name.toUpperCase().replace('TIMESTAMP', `TIMESTAMP(${fraction})`);
}

function dataScaleOf(type: ColumnDataType): number | null {
  const name = type.name.toUpperCase();
  if (isTimestamp(type)) return type.precision ?? 6;
  if (name === 'NUMBER') return type.scale ?? (type.precision === undefined ? null : 0);
  return null;
}

function defaultTextOf(expr: object | undefined, value: unknown): string | null {
  const node = expr as { type?: string; value?: unknown; name?: string } | undefined;
  if (node?.type === 'Literal') return typeof node.value === 'string' ? `'${node.value}'` : String(node.value ?? 'NULL');
  if (node?.type === 'Identifier' && node.name) return node.name;
  if (value === undefined || value === null) return null;
  return typeof value === 'string' ? `'${value}'` : String(value);
}

const COLUMNS = [
  col.str('OWNER', 128), col.str('TABLE_NAME', 128), col.str('COLUMN_NAME', 128), col.str('DATA_TYPE', 128), col.str('DATA_TYPE_MOD', 3), col.str('DATA_TYPE_OWNER', 128),
  col.num('DATA_LENGTH'), col.num('DATA_PRECISION'), col.num('DATA_SCALE'), col.str('NULLABLE', 1), col.num('COLUMN_ID'), col.num('DEFAULT_LENGTH'), col.long('DATA_DEFAULT'),
  col.str('DATA_DEFAULT_VC', 4000), col.num('NUM_DISTINCT'), col.str('LOW_VALUE', 2000), col.str('HIGH_VALUE', 2000), col.num('DENSITY'), col.num('NUM_NULLS'), col.num('NUM_BUCKETS'),
  col.date('LAST_ANALYZED'), col.num('SAMPLE_SIZE'), col.str('CHARACTER_SET_NAME', 44), col.num('CHAR_COL_DECL_LENGTH'), col.str('GLOBAL_STATS', 3), col.str('USER_STATS', 3),
  col.num('AVG_COL_LEN'), col.num('CHAR_LENGTH'), col.str('CHAR_USED', 1), col.str('V80_FMT_IMAGE', 3), col.str('DATA_UPGRADED', 3), col.str('HISTOGRAM', 15), col.str('DEFAULT_ON_NULL', 3),
  col.str('DEFAULT_ON_NULL_UPD', 3), col.str('RESERVABLE_COLUMN', 3), col.str('IDENTITY_COLUMN', 3), col.str('SENSITIVE_COLUMN', 3), col.str('EVALUATION_EDITION', 128),
  col.str('UNUSABLE_BEFORE', 128), col.str('UNUSABLE_BEGINNING', 128), col.str('COLLATION', 100), col.str('DOMAIN_OWNER', 128), col.str('DOMAIN_NAME', 128),
  col.str('DOMAIN_COLUMN_NAME', 128), col.num('DOMAIN_ASSOCIATION_ID'), col.str('JSON_MODIFIER', 3), col.str('VECTOR_INFO', 3),
];

export interface TableColumnRecord {
  cells: (string | number | null)[];
  invisible: boolean;
  virtual: boolean;
  segmentColumnId: number | null;
  internalColumnId: number;
  generated?: boolean;
  qualifiedName?: string;
}

export const TAB_COLUMN_NAMES: readonly string[] = COLUMNS.map(c => c.name);

function withStatistics(cells: (string | number | null)[], stats: import('../statistics/StatisticsManager').ColumnStatistics | undefined): (string | number | null)[] {
  if (stats === undefined) return cells;
  const at = (name: string): number => TAB_COLUMN_NAMES.indexOf(name);
  const filled = [...cells];
  filled[at('NUM_DISTINCT')] = stats.numDistinct;
  filled[at('LOW_VALUE')] = stats.lowValue === '' ? null : stats.lowValue;
  filled[at('HIGH_VALUE')] = stats.highValue === '' ? null : stats.highValue;
  filled[at('DENSITY')] = stats.density;
  filled[at('NUM_NULLS')] = stats.numNulls;
  filled[at('NUM_BUCKETS')] = stats.numBuckets;
  filled[at('LAST_ANALYZED')] = stats.lastAnalyzed.toISOString();
  filled[at('SAMPLE_SIZE')] = stats.sampleSize;
  filled[at('GLOBAL_STATS')] = stats.analyzed ? 'NO' : 'YES';
  filled[at('AVG_COL_LEN')] = stats.analyzed ? Math.max(0, stats.avgColLen - 1) : stats.avgColLen;
  filled[at('HISTOGRAM')] = stats.histogram;
  return filled;
}

function laidColumnOf(place: LaidColumn, source: ColumnMeta): ColumnMeta {
  return place.item === source.name && place.name === source.name ? source : { name: place.name, dataType: { ...place.dataType, nullable: true }, ordinalPosition: source.ordinalPosition, invisible: true };
}

function clusterShape(cluster: ClusterMeta): TableMeta {
  return {
    schema: cluster.schema, name: cluster.name, constraints: [], rowCount: 0,
    columns: cluster.columns.map((column, ordinalPosition) => ({ name: column.name, dataType: column.dataType, ordinalPosition })),
  };
}

export function tableColumnRecords(
  storage: import('../OracleStorage').OracleStorage, layout: ColumnLayout, statistics?: import('../statistics/StatisticsManager').StatisticsManager,
  wanted: (table: TableMeta) => boolean = table => table.nestedIn === undefined,
): TableColumnRecord[] {
  const columnStats = new Map<string, import('../statistics/StatisticsManager').ColumnStatistics>();
  for (const stats of statistics?.getAllColumnStats() ?? []) columnStats.set(`${stats.owner}.${stats.tableName}.${stats.columnName}`, stats);
  const records: TableColumnRecord[] = [];
  for (const t of [...storage.getAllTables(), ...storage.getAllClusters().map(clusterShape)].filter(wanted)) {
    let visibleId = 0;
    const laid = layout.of(t);
    laid.forEach(place => {
      const c: ColumnMeta = laidColumnOf(place, t.columns[place.source]);
      const invisible = place.hidden;
      const declared = c === t.columns[place.source];
      const notNull = !c.dataType.nullable || t.constraints.some(k =>
        (k.type === 'NOT_NULL' && k.validated !== false && k.columns.length === 1 && k.columns[0] === c.name)
        || (k.type === 'PRIMARY_KEY' && k.columns.includes(c.name)));
      const name = c.dataType.name.toUpperCase();
      const isNumber = name === 'NUMBER' || name === 'FLOAT';
      const isChar = name === 'VARCHAR2' || name === 'CHAR' || name === 'NVARCHAR2' || name === 'NCHAR';
      const defaultText = c.virtual ? c.virtual.text
        : c.identity ? `"${t.schema}"."${c.identity.sequence}".nextval`
        : c.defaultText ?? defaultTextOf(c.defaultExpr, c.defaultValue);
      if (!invisible) visibleId++;
      records.push({
        invisible,
        virtual: place.virtual,
        segmentColumnId: place.segmentId,
        internalColumnId: place.internalId,
        ...(declared ? {} : { generated: true, qualifiedName: place.item }),
        cells: withStatistics([
          t.schema, t.name, c.name, dataTypeTextOf(c.dataType), null, place.typeOwner,
          place.length, isNumber ? c.dataType.precision ?? null : null, dataScaleOf(c.dataType),
          notNull ? 'N' : 'Y', declared && invisible && t.nestedIn === undefined ? null : invisible && (declared || visibleId === 0) ? null : visibleId, defaultText === null ? null : defaultText.length, defaultText, defaultText,
          null, null, null, null, null, null, null, null,
          isChar ? 'CHAR_CS' : null, isChar ? dataLengthOf(c.dataType) : null, 'NO', 'NO', null, isChar ? c.dataType.precision ?? null : 0, isChar ? (c.dataType.charSemantics ? 'C' : 'B') : null,
          'YES', 'YES', 'NONE', c.defaultOnNull || (c.identity?.onNull === true) ? 'YES' : 'NO', 'NO', 'NO', c.identity ? 'YES' : 'NO', 'NO', null, null, null, isChar ? 'USING_NLS_COMP' : null, null, null, null, null, null, null,
        ], columnStats.get(`${t.schema}.${t.name}.${c.name.toUpperCase()}`)),
      });
    });
    const siblings = storage.getIndexes(t.schema, t.name);
    for (const hidden of hiddenIndexColumns(t, siblings, laid.length)) {
      const entry = indexColumnEntries(hidden.index, t, siblings, laid.length)[hidden.position];
      const attribute = laid.find(place => place.item.startsWith('"') && !place.virtual && entry.expression?.includes(place.item));
      const source = attribute !== undefined ? { name: attribute.item, dataType: attribute.dataType } : t.columns.find(column => entry.expression?.toUpperCase().includes(`"${column.name.toUpperCase()}"`));
      const numeric = entry.expression !== null && /^[^']*[-+*/]/.test(entry.expression.replace(/"[^"]*"/g, 'c'));
      const textual = source !== undefined && ['VARCHAR2', 'CHAR', 'NVARCHAR2', 'NCHAR'].includes(source.dataType.name.toUpperCase());
      const formatted = entry.expression === null ? null : /^TO_CHAR\(.*,'([^']*)'\)$/i.exec(entry.expression);
      const reversedText = textual && entry.expression === `"${source.name.toUpperCase()}"`;
      const typeText = reversedText ? 'RAW' : formatted !== null ? 'VARCHAR2' : numeric ? 'NUMBER' : source === undefined ? 'VARCHAR2' : dataTypeTextOf(source.dataType);
      const typeLength = reversedText ? dataLengthOf(source.dataType) + 6 : formatted !== null ? formatted[1].length : numeric ? 22 : source === undefined ? 4 : dataLengthOf(source.dataType);
      const charSemantics = formatted !== null || (textual && !reversedText);
      records.push({
        invisible: true,
        virtual: true,
        generated: true,
        segmentColumnId: null,
        internalColumnId: hidden.internalId,
        cells: [
          t.schema, t.name, hidden.name, typeText, null, null,
          typeLength, null, null,
          'Y', null, entry.expression?.length ?? null, entry.expression, entry.expression,
          null, null, null, null, null, null, null, null,
          charSemantics ? 'CHAR_CS' : null, charSemantics ? typeLength : null, 'NO', 'NO', null, charSemantics ? typeLength : 0, charSemantics ? 'B' : null,
          'YES', 'YES', 'NONE', 'NO', 'NO', 'NO', 'NO', 'NO', null, null, null, charSemantics ? 'USING_NLS_COMP' : null, null, null, null, null, null, null,
        ],
      });
    }
    for (const unused of t.unusedColumnDefinitions ?? []) {
      const isChar = ['VARCHAR2', 'CHAR', 'NVARCHAR2', 'NCHAR'].includes(unused.dataType.name.toUpperCase());
      const isNumber = ['NUMBER', 'FLOAT'].includes(unused.dataType.name.toUpperCase());
      const segmentOfUnused = unused.internalId;
      records.push({
        invisible: true,
        virtual: false,
        segmentColumnId: segmentOfUnused,
        internalColumnId: unused.internalId,
        cells: [
          t.schema, t.name, unused.name, dataTypeTextOf(unused.dataType), null, null,
          dataLengthOf(unused.dataType), isNumber ? unused.dataType.precision ?? null : null, dataScaleOf(unused.dataType),
          unused.nullable ? 'Y' : 'N', null, null, null, null,
          null, null, null, null, null, null, null, null,
          isChar ? 'CHAR_CS' : null, isChar ? dataLengthOf(unused.dataType) : null, 'NO', 'NO', null, isChar ? unused.dataType.precision ?? null : 0, isChar ? (unused.dataType.charSemantics ? 'C' : 'B') : null,
          'YES', 'YES', 'NONE', 'NO', 'NO', 'NO', 'NO', 'NO', null, null, null, isChar ? 'USING_NLS_COMP' : null, null, null, null, null, null, null,
        ],
      });
    }
  }
  return records;
}

interface ViewColumn {
  readonly name: string;
  readonly type: ColumnDataType | undefined;
  readonly nullable: boolean;
}

function viewColumnRecord(owner: string, view: string, column: ViewColumn, position: number): TableColumnRecord {
  const { type } = column;
  const name = type?.name.toUpperCase() ?? 'VARCHAR2';
  const isNumber = name === 'NUMBER' || name === 'FLOAT';
  const isChar = name === 'VARCHAR2' || name === 'CHAR' || name === 'NVARCHAR2' || name === 'NCHAR';
  return {
    invisible: false,
    virtual: false,
    segmentColumnId: position,
    internalColumnId: position,
    cells: [
      owner, view, column.name, type ? dataTypeTextOf(type) : 'VARCHAR2', null, null,
      type ? dataLengthOf(type) : null, isNumber ? type?.precision ?? null : null, type ? dataScaleOf(type) : null,
      column.nullable ? 'Y' : 'N', position, null, null, null,
      null, null, null, null, null, null, null, null,
      isChar ? 'CHAR_CS' : null, isChar && type ? dataLengthOf(type) : null, 'NO', 'NO', null, isChar ? type?.precision ?? null : 0, isChar ? (type?.charSemantics ? 'C' : 'B') : null,
      'YES', 'YES', 'NONE', 'NO', 'NO', 'NO', 'NO', 'NO', null, null, null, isChar ? 'USING_NLS_COMP' : null, null, null, null, null, null, null,
    ],
  };
}

const suppliedRecords = new WeakMap<readonly string[], readonly TableColumnRecord[]>();

function suppliedViewRecords(viewNames: readonly string[]): readonly TableColumnRecord[] {
  let records = suppliedRecords.get(viewNames);
  if (records === undefined) {
    records = viewNames.flatMap(queried => {
      const view = suppliedObject(queried);
      return view === null ? [] : suppliedViewColumns(queried).map((column, index) =>
        viewColumnRecord(view.owner, view.name, { name: column.name, type: column.dataType, nullable: column.dataType.nullable }, index + 1));
    });
    for (const { cells } of records) Object.freeze(cells);
    suppliedRecords.set(viewNames, records);
  }
  return records;
}

export function relationColumnRecords(
  storage: import('../OracleStorage').OracleStorage, catalog: import('../OracleCatalog').OracleCatalog, types: TypeRegistry, statistics?: import('../statistics/StatisticsManager').StatisticsManager,
  onlyOwner?: string,
): TableColumnRecord[] {
  return [
    ...tableColumnRecords(storage, new ColumnLayout(types, dataLengthOf), statistics),
    ...storage.getAllViews().flatMap(view => (view.columns ?? []).map((name, index) =>
      viewColumnRecord(view.schema, view.name, { name, type: view.columnTypes?.[index], nullable: view.columnNullable?.[index] !== false }, index + 1))),
    ...(ownsSuppliedViews(onlyOwner) ? suppliedViewRecords(catalog.suppliedViewNames()) : []),
  ];
}

registerView({
  name: 'DBA_TAB_COLUMNS',
  comment: 'Table columns',
  query({ storage, catalog, instance, onlyOwner }) {
    const rows: (string | number | null)[][] = [];
    for (const record of relationColumnRecords(storage, catalog, instance.types, instance.statistics, onlyOwner)) {
      if (!record.invisible) rows.push(record.cells);
    }
    return queryResult(COLUMNS, rows);
  },
});
