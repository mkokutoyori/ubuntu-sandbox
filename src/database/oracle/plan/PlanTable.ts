import { parseOracleType } from '../../engine/catalog/DataType';
import type { CellValue, ColumnMeta, StorageRow, TableMeta } from '../../engine/storage/BaseStorage';
import type { OracleStorage } from '../OracleStorage';
import type { OracleCatalog } from '../OracleCatalog';
import { ExecutionPlan, PlanNode, hasNoCost, hasNoEstimate, insertsOnlyValues, operationColumnsOf, operationNamed, type PlanOperation } from './ExecutionPlan';

export const PLAN_TABLE_NAME = 'PLAN_TABLE$';
export const PLAN_TABLE_SYNONYM = 'PLAN_TABLE';
export const PLAN_TABLE_OBJECT_ID = 7530;

const COLUMN_DEFINITIONS: ReadonlyArray<readonly [name: string, type: string, length?: number]> = [
  ['STATEMENT_ID', 'VARCHAR2', 30], ['PLAN_ID', 'NUMBER'], ['TIMESTAMP', 'DATE'], ['REMARKS', 'VARCHAR2', 4000],
  ['OPERATION', 'VARCHAR2', 30], ['OPTIONS', 'VARCHAR2', 255], ['OBJECT_NODE', 'VARCHAR2', 128], ['OBJECT_OWNER', 'VARCHAR2', 128],
  ['OBJECT_NAME', 'VARCHAR2', 128], ['OBJECT_ALIAS', 'VARCHAR2', 261], ['OBJECT_INSTANCE', 'NUMERIC'], ['OBJECT_TYPE', 'VARCHAR2', 30],
  ['OPTIMIZER', 'VARCHAR2', 255], ['SEARCH_COLUMNS', 'NUMBER'], ['ID', 'NUMERIC'], ['PARENT_ID', 'NUMERIC'], ['DEPTH', 'NUMERIC'],
  ['POSITION', 'NUMERIC'], ['COST', 'NUMERIC'], ['CARDINALITY', 'NUMERIC'], ['BYTES', 'NUMERIC'], ['OTHER_TAG', 'VARCHAR2', 255],
  ['PARTITION_START', 'VARCHAR2', 255], ['PARTITION_STOP', 'VARCHAR2', 255], ['PARTITION_ID', 'NUMERIC'], ['OTHER', 'LONG'],
  ['DISTRIBUTION', 'VARCHAR2', 30], ['CPU_COST', 'NUMERIC'], ['IO_COST', 'NUMERIC'], ['TEMP_SPACE', 'NUMERIC'],
  ['ACCESS_PREDICATES', 'VARCHAR2', 4000], ['FILTER_PREDICATES', 'VARCHAR2', 4000], ['PROJECTION', 'VARCHAR2', 4000], ['TIME', 'NUMERIC'],
  ['QBLOCK_NAME', 'VARCHAR2', 128], ['OTHER_XML', 'CLOB'],
];

const REQUIRED_COLUMNS: readonly string[] = [
  'STATEMENT_ID', 'TIMESTAMP', 'OPERATION', 'OPTIONS', 'OBJECT_NODE', 'OBJECT_OWNER', 'OBJECT_NAME', 'OBJECT_INSTANCE', 'OBJECT_TYPE',
  'SEARCH_COLUMNS', 'ID', 'PARENT_ID', 'POSITION', 'OTHER',
];

export const PLAN_TABLE_SCRIPT = `create table ${PLAN_TABLE_SYNONYM} sharing=none (
${COLUMN_DEFINITIONS.map(([name, type, length]) => `        ${name.toLowerCase().padEnd(19)}${type.toLowerCase()}${length === undefined ? '' : `(${length})`}`).join(',\n')}
);
`;

const SUPPLIED_ORDER = COLUMN_DEFINITIONS.flatMap(definition => {
  if (definition[0] === 'OTHER_XML') return [];
  return definition[0] === 'OTHER' ? [definition, COLUMN_DEFINITIONS[COLUMN_DEFINITIONS.length - 1]] : [definition];
});

const columnsOfPlanTable = (): ColumnMeta[] => SUPPLIED_ORDER.map(([name, type, length], ordinalPosition) => ({
  name, ordinalPosition, dataType: type === 'NUMERIC' ? parseOracleType('NUMBER', 38, 0) : parseOracleType(type, length),
}));

export function installPlanTable(storage: OracleStorage, catalog: OracleCatalog): void {
  storage.createTable({
    schema: 'SYS', name: PLAN_TABLE_NAME, columns: columnsOfPlanTable(), constraints: [], temporary: true, onCommit: 'PRESERVE_ROWS', rowCount: 0,
  });
  storage.createSynonym({ owner: 'PUBLIC', name: PLAN_TABLE_SYNONYM, tableOwner: 'SYS', tableName: PLAN_TABLE_NAME, isPublic: true });
  for (const privilege of ['DELETE', 'INSERT', 'SELECT', 'UPDATE']) catalog.grantTablePrivilege('PUBLIC', privilege, 'SYS', PLAN_TABLE_NAME);
}

export const isPlanTableFormat = (table: TableMeta): boolean => {
  const present = new Set(table.columns.map(column => column.name));
  return REQUIRED_COLUMNS.every(name => present.has(name));
};

export interface ExplainedStatement {
  readonly statementId: string | null;
  readonly planId: number;
  readonly schema: string;
  readonly sampled: boolean;
  readonly explainedAt: string;
  readonly plan: ExecutionPlan;
}

const OPTIMIZED_ROOT = 'ALL_ROWS';
const OPTIMIZED_WITH_STATISTICS = 'ANALYZED';
const DETAILED_NODE = 1;

function otherXml({ plan, schema, sampled }: ExplainedStatement): string {
  const readsTable = plan.nodes.some(node => node.objectOwner !== null && node.objectOwner !== 'SYS');
  return ['<other_xml>',
    readsTable ? '<info type="has_user_tab">yes</info>' : '',
    '<info type="db_version">19.0.0.0</info>',
    `<info type="parse_schema"><![CDATA["${schema}"]]></info>`,
    sampled ? '<info type="dynamic_sampling" note="y">2</info>' : '',
    plan.adaptive ? '<info type="adaptive_plan" note="y">yes</info>' : '',
    insertsOnlyValues(plan.nodes) ? '' : `<info type="plan_hash">${plan.planHashValue}</info>`,
    '</other_xml>'].join('');
}

function cellsOf(explained: ExplainedStatement, node: PlanNode): Record<string, CellValue> {
  const [operation, options] = operationColumnsOf(node);
  const costed = !hasNoCost(node);
  const estimated = !hasNoEstimate(node);
  const isRoot = node.parentId === null;
  const isIndex = node.objectType?.startsWith('INDEX') === true;
  const servesRowids = isIndex && explained.plan.nodes.some(({ id, operation: reader }) => id === node.parentId && reader === 'TABLE ACCESS');
  const analyzed = !explained.sampled && (node.objectType === 'TABLE' || isIndex) && estimated;
  return {
    STATEMENT_ID: explained.statementId, PLAN_ID: explained.planId, TIMESTAMP: explained.explainedAt,
    OPERATION: operation, OPTIONS: options === '' ? null : options, OBJECT_OWNER: node.objectOwner, OBJECT_NAME: node.objectName, OBJECT_TYPE: estimated ? node.objectType : null,
    OPTIMIZER: isRoot ? OPTIMIZED_ROOT : analyzed ? OPTIMIZED_WITH_STATISTICS : null,
    ID: node.id, PARENT_ID: node.parentId, DEPTH: node.depth, POSITION: isRoot ? node.cost : node.position,
    COST: costed ? node.cost : null, CARDINALITY: estimated ? node.cardinality : null, SEARCH_COLUMNS: isIndex && node.accessPredicates !== null ? 1 : null, BYTES: estimated && !servesRowids && node.bytes > 0 ? node.bytes : null,
    CPU_COST: costed ? node.cpuCost : null, IO_COST: costed ? node.ioCost : null, TIME: costed ? 1 : null,
    ACCESS_PREDICATES: node.accessPredicates, FILTER_PREDICATES: node.filterPredicates, PROJECTION: node.projection,
    OTHER_XML: node.id === DETAILED_NODE ? otherXml(explained) : null,
  };
}

export function planRowsFor(table: TableMeta, explained: ExplainedStatement): StorageRow[] {
  return explained.plan.nodes.map(node => {
    const cells = cellsOf(explained, node);
    return table.columns.map(column => cells[column.name] ?? null);
  });
}

type PlanRow = (column: string) => CellValue;

const textOf = (value: CellValue): string | null => (value === null || value === undefined ? null : String(value));
const numberOf = (value: CellValue): number => (value === null || value === undefined ? 0 : Number(value));
const infoOf = (xml: string, type: string): string | null => new RegExp(`<info type="${type}"[^>]*>([^<]*)</info>`).exec(xml)?.[1] ?? null;

function nodeOf(cell: PlanRow, depth: number): PlanNode {
  const { operation, options } = operationNamed(textOf(cell('OPERATION')) ?? '', textOf(cell('OPTIONS')) ?? '');
  const parent = cell('PARENT_ID');
  return new PlanNode(
    numberOf(cell('ID')), parent === null ? null : Number(parent), numberOf(cell('POSITION')), depth, operation as PlanOperation, options,
    textOf(cell('OBJECT_OWNER')), textOf(cell('OBJECT_NAME')), textOf(cell('OBJECT_TYPE')), numberOf(cell('COST')), numberOf(cell('CARDINALITY')), numberOf(cell('BYTES')),
    numberOf(cell('CPU_COST')), numberOf(cell('IO_COST')), textOf(cell('ACCESS_PREDICATES')), textOf(cell('FILTER_PREDICATES')), textOf(cell('PROJECTION')),
  );
}

export interface DisplayedPlan {
  readonly plan: ExecutionPlan;
  readonly sampled: boolean;
}

export function lastPlanIn(table: TableMeta, rows: readonly StorageRow[], statementId: string | null): DisplayedPlan | null {
  const positions = new Map(table.columns.map((column, at) => [column.name, at]));
  const read = rows.map((row): PlanRow => column => row[positions.get(column) ?? -1] ?? null);
  const planIdOf = (row: PlanRow): number => numberOf(row('PLAN_ID'));
  const candidates = read.filter(row => (statementId === null ? row('PLAN_ID') !== null : row('STATEMENT_ID') === statementId));
  if (candidates.length === 0) return null;
  const latest = candidates.reduce((highest, row) => Math.max(highest, planIdOf(row)), 0);
  const ordered = candidates.filter(row => planIdOf(row) === latest).sort((left, right) => numberOf(left('ID')) - numberOf(right('ID')));
  const xml = ordered.map(row => textOf(row('OTHER_XML'))).find(text => text !== null) ?? '';
  const nodes = ordered.map(row => nodeOf(row, numberOf(row('DEPTH'))));
  const plan = new ExecutionPlan({
    sqlId: '', sqlText: '', nodes, planHashValue: Number(infoOf(xml, 'plan_hash') ?? 0), adaptive: infoOf(xml, 'adaptive_plan') !== null,
  });
  return { plan, sampled: infoOf(xml, 'dynamic_sampling') !== null };
}
