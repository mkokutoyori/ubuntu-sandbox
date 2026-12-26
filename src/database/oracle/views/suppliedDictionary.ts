import { oracleNumber, type ColumnDataType } from '../../engine/catalog/DataType';
import { capturedViewNames, capturedViewShape, columnsInContainer } from './realColumnTypes';

export interface SuppliedObject {
  readonly owner: string;
  readonly name: string;
  readonly type: 'VIEW' | 'TABLE';
}

export interface SuppliedSynonym {
  readonly name: string;
  readonly tableOwner: string;
  readonly tableName: string;
}

const SYSTEM_TABLES: ReadonlySet<string> = new Set(['AUDIT_ACTIONS', 'SYSTEM_PRIVILEGE_MAP', 'FGA_LOG$']);

const SYNONYM_TARGETS: ReadonlyMap<string, string> = new Map([
  ['DBA_LOCKS', 'DBA_LOCK'], ['DBA_XS_PRIVILEGE_GRANTS', 'DBA_XS_COLUMN_CONSTRAINTS'],
  ['V$OBJECT_USAGE', 'USER_OBJECT_USAGE'], ['V$TEMPSEG_USAGE', 'V_$SORT_USAGE'],
]);

const SHORT_SYNONYMS: ReadonlyArray<readonly [string, string]> = [
  ['CAT', 'USER_CATALOG'], ['CLU', 'USER_CLUSTERS'], ['COLS', 'USER_TAB_COLUMNS'], ['DICT', 'DICTIONARY'], ['IND', 'USER_INDEXES'], ['OBJ', 'USER_OBJECTS'],
  ['RECYCLEBIN', 'USER_RECYCLEBIN'], ['SEQ', 'USER_SEQUENCES'], ['SYN', 'USER_SYNONYMS'], ['TABS', 'USER_TABLES'], ['DUAL', 'DUAL'], ['DICTIONARY', 'DICTIONARY'], ['TAB', 'TAB'],
];

const WITHOUT_SYNONYM: ReadonlySet<string> = new Set([
  'FGA_LOG$', 'DBA_SECUREFILE_LOGS', 'DBA_SECUREFILE_LOG_INSTANCES', 'DBA_SECUREFILE_LOG_PARTITIONS', 'DBA_SECUREFILE_LOG_TABLES', 'DBA_XS_MODIFIED_POLICIES',
]);

const WITHOUT_GLOBAL_VIEW = /^V\$(?:BACKUP_(?:FILES|.*_(?:DETAILS|SUMMARY))|DIAG_(?:ALERT_EXT|INCIDENT|PROBLEM)|FLASHBACK_TXN_(?:GRAPH|MODS)|FLASH_RECOVERY_AREA_USAGE|RECOVERY_AREA_USAGE|RECOVERY_FILE_DEST|RMAN_BACKUP_JOB_DETAILS|RMAN_BACKUP_TYPE|RMAN_STATUS|ROLLNAME|RSRC_CONSUMER_GROUP_CPU_MTH|WAIT_CHAINS|BLOCK_CHANGE_TRACKING)$/;

const WITHOUT_INSTANCE_COLUMN: ReadonlySet<string> = new Set(['V$DATAGUARD_CONFIG', 'V$TIMEZONE_NAMES', 'V$TIMEZONE_FILE']);

export function namesTheInstance(singleInstanceView: string, columns: ReadonlyArray<{ readonly name: string }>): boolean {
  return !WITHOUT_INSTANCE_COLUMN.has(singleInstanceView) && !columns.some(column => column.name === 'INST_ID');
}

export function dictionaryObjectName(queried: string): string {
  return queried.replace(/^(G?V)\$/, '$1_$');
}

export function queriedViewName(dictionaryName: string): string {
  return dictionaryName.replace(/^(G?V)_\$/, '$1$');
}

const DICTIONARY_OWNERS: ReadonlySet<string> = new Set(['SYS', 'AUDSYS', 'DVSYS']);

export function ownsSuppliedViews(owner: string | undefined): boolean {
  return owner === undefined || DICTIONARY_OWNERS.has(owner);
}

function ownerOf(view: string): string {
  if (view === 'UNIFIED_AUDIT_TRAIL') return 'AUDSYS';
  return view.startsWith('DBA_DV_') ? 'DVSYS' : 'SYS';
}

export function suppliedObject(queried: string): SuppliedObject | null {
  if (queried.startsWith('X$') || SYNONYM_TARGETS.has(queried)) return null;
  if (queried.startsWith('SYS.')) return { owner: 'SYS', name: queried.slice('SYS.'.length), type: 'TABLE' };
  if (SYSTEM_TABLES.has(queried)) return { owner: 'SYS', name: queried, type: 'TABLE' };
  return { owner: ownerOf(queried), name: dictionaryObjectName(queried), type: 'VIEW' };
}

export function viewBehindSynonym(name: string): string | null {
  const target = SYNONYM_TARGETS.get(name) ?? SHORT_SYNONYMS.find(([synonym]) => synonym === name)?.[1];
  return target === undefined || target === name ? null : queriedViewName(target);
}

function globalViewOf(queried: string): string | null {
  return queried.startsWith('V$') && !SYNONYM_TARGETS.has(queried) && !WITHOUT_GLOBAL_VIEW.test(queried) ? `G${queried}` : null;
}

function containerViewOf(queried: string): string | null {
  return queried.startsWith('DBA_') && !SYNONYM_TARGETS.has(queried) && ownerOf(queried) === 'SYS' ? queried.replace(/^DBA_/, 'CDB_') : null;
}

export function localViewOf(containerView: string): string {
  return containerView.replace(/^CDB_/, 'DBA_');
}

export function completedViewNames(described: Iterable<string>): string[] {
  const names = new Set(described);
  for (const name of capturedViewNames()) if (!name.startsWith('SYS.')) names.add(name);
  for (const synonym of SYNONYM_TARGETS.keys()) names.add(synonym);
  for (const name of [...names]) {
    const twin = globalViewOf(name) ?? containerViewOf(name);
    if (twin !== null) names.add(twin);
  }
  return [...names];
}

export function suppliedSynonyms(viewNames: readonly string[]): SuppliedSynonym[] {
  const synonyms = new Map<string, SuppliedSynonym>();
  for (const [name, tableName] of SHORT_SYNONYMS) synonyms.set(name, { name, tableOwner: 'SYS', tableName });
  for (const name of viewNames) {
    if (name.startsWith('X$') || name.startsWith('SYS.') || WITHOUT_SYNONYM.has(name) || synonyms.has(name)) continue;
    synonyms.set(name, { name, tableOwner: ownerOf(name), tableName: SYNONYM_TARGETS.get(name) ?? dictionaryObjectName(name) });
  }
  return [...synonyms.values()];
}

export function suppliedViewColumns(queried: string): ReadonlyArray<{ readonly name: string; readonly dataType: ColumnDataType }> {
  const own = capturedViewShape(queried);
  if (own !== null) return own;
  if (queried.startsWith('CDB_')) {
    const local = capturedViewShape(localViewOf(queried)) ?? [];
    return local.length === 0 ? [] : columnsInContainer(local);
  }
  if (!queried.startsWith('GV$')) return [];
  const single = queried.slice(1);
  const shape = capturedViewShape(single) ?? [];
  if (shape.length === 0 || !namesTheInstance(single, shape)) return shape;
  return [{ name: 'INST_ID', dataType: oracleNumber() }, ...shape];
}

export function suppliedViewText(queried: string): string | null {
  if (!/^G?V\$/.test(queried)) return null;
  const columns = suppliedViewColumns(queried);
  if (columns.length === 0) return null;
  const [select, from] = queried.startsWith('V$ASM_') ? ['SELECT', 'FROM'] : ['select', 'from'];
  return `${select} ${columns.map(column => `"${column.name}"`).join(',')} ${from} ${queried.toLowerCase()}`;
}
