import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import type { TableMeta } from '../../engine/storage/BaseStorage';
import { registerView } from './registry';

type Cell = string | number | null;

const LAYOUT: readonly (readonly [name: string, kind: 'str' | 'num' | 'date', width?: number])[] = [
  ['OWNER', 'str', 128], ['TABLE_NAME', 'str', 128], ['TABLESPACE_NAME', 'str', 30], ['CLUSTER_NAME', 'str', 128], ['IOT_NAME', 'str', 128], ['STATUS', 'str', 8], ['PCT_FREE', 'num'], ['PCT_USED', 'num'], ['INI_TRANS', 'num'], ['MAX_TRANS', 'num'],
  ['INITIAL_EXTENT', 'num'], ['NEXT_EXTENT', 'num'], ['MIN_EXTENTS', 'num'], ['MAX_EXTENTS', 'num'], ['PCT_INCREASE', 'num'], ['FREELISTS', 'num'], ['FREELIST_GROUPS', 'num'], ['LOGGING', 'str', 3], ['BACKED_UP', 'str', 1],
  ['NUM_ROWS', 'num'], ['BLOCKS', 'num'], ['EMPTY_BLOCKS', 'num'], ['AVG_SPACE', 'num'], ['CHAIN_CNT', 'num'], ['AVG_ROW_LEN', 'num'], ['AVG_SPACE_FREELIST_BLOCKS', 'num'], ['NUM_FREELIST_BLOCKS', 'num'], ['DEGREE', 'str', 10],
  ['INSTANCES', 'str', 10], ['CACHE', 'str', 5], ['TABLE_LOCK', 'str', 8], ['SAMPLE_SIZE', 'num'], ['LAST_ANALYZED', 'date'], ['PARTITIONED', 'str', 3], ['IOT_TYPE', 'str', 12], ['TEMPORARY', 'str', 1], ['SECONDARY', 'str', 1], ['NESTED', 'str', 3],
  ['BUFFER_POOL', 'str', 7], ['FLASH_CACHE', 'str', 7], ['CELL_FLASH_CACHE', 'str', 7], ['ROW_MOVEMENT', 'str', 8], ['GLOBAL_STATS', 'str', 3], ['USER_STATS', 'str', 3], ['DURATION', 'str', 15], ['SKIP_CORRUPT', 'str', 8], ['MONITORING', 'str', 3],
  ['CLUSTER_OWNER', 'str', 128], ['DEPENDENCIES', 'str', 8], ['COMPRESSION', 'str', 8], ['COMPRESS_FOR', 'str', 30], ['DROPPED', 'str', 3], ['READ_ONLY', 'str', 3], ['SEGMENT_CREATED', 'str', 3], ['RESULT_CACHE', 'str', 7], ['CLUSTERING', 'str', 3],
  ['ACTIVITY_TRACKING', 'str', 23], ['DML_TIMESTAMP', 'str', 25], ['HAS_IDENTITY', 'str', 3], ['CONTAINER_DATA', 'str', 3], ['INMEMORY', 'str', 8], ['INMEMORY_PRIORITY', 'str', 8], ['INMEMORY_DISTRIBUTE', 'str', 15], ['INMEMORY_COMPRESSION', 'str', 17],
  ['INMEMORY_DUPLICATE', 'str', 13], ['DEFAULT_COLLATION', 'str', 100], ['DUPLICATED', 'str', 1], ['SYNCHRONOUS_DUPLICATED', 'str', 1], ['SHARDED', 'str', 1], ['EXTERNALLY_SHARDED', 'str', 1], ['EXTERNALLY_DUPLICATED', 'str', 1], ['EXTERNAL', 'str', 3],
  ['HYBRID', 'str', 3], ['CELLMEMORY', 'str', 24], ['CONTAINERS_DEFAULT', 'str', 3], ['CONTAINER_MAP', 'str', 3], ['EXTENDED_DATA_LINK', 'str', 3], ['EXTENDED_DATA_LINK_MAP', 'str', 3], ['INMEMORY_SERVICE', 'str', 12], ['INMEMORY_SERVICE_NAME', 'str', 1000],
  ['CONTAINER_MAP_OBJECT', 'str', 3], ['MEMOPTIMIZE_READ', 'str', 8], ['MEMOPTIMIZE_WRITE', 'str', 8], ['HAS_SENSITIVE_COLUMN', 'str', 3], ['ADMIT_NULL', 'str', 3], ['DATA_LINK_DML_ENABLED', 'str', 3], ['LOGICAL_REPLICATION', 'str', 8],
  ['STAGING', 'str', 3], ['ROW_CHANGE_TRACKING', 'str', 3], ['HAS_RESERVABLE_COLUMN', 'str', 3], ['VECTOR_INDEX_TYPE', 'str', 28], ['POSTCOMMIT_DUPLICATED', 'str', 3],
];

function rowOf(t: TableMeta, stats: { numRows: number; blocks: number; emptyBlocks: number; avgSpace: number; avgRowLen: number; chainCount: number; lastAnalyzed: Date; sampleSize: number } | undefined): Record<string, Cell> {
  const partitioned = t.partitioning !== undefined;
  const temporary = t.temporary === true;
  const iot = t.organizationIndex === true;
  const comp = t.compression ?? { enabled: false };
  const physical = t.physical ?? {};
  const segmentCreated = t.segmentCreated === true || t.rowCount > 0;
  const heap = !iot && !partitioned;
  return {
    OWNER: t.schema, TABLE_NAME: t.name, TABLESPACE_NAME: temporary || iot || partitioned ? null : t.tablespace ?? 'USERS', STATUS: 'VALID',
    PCT_FREE: partitioned ? null : iot ? 0 : physical.pctFree ?? (comp.enabled && comp.for === 'BASIC' ? 0 : 10), PCT_USED: iot ? 0 : temporary ? 40 : physical.pctUsed ?? null, INI_TRANS: iot ? 0 : physical.initTrans ?? 1, MAX_TRANS: iot ? 0 : physical.maxTrans ?? 255,
    FREELISTS: temporary ? 1 : null, FREELIST_GROUPS: temporary ? 1 : null, LOGGING: heap ? (temporary ? 'NO' : physical.logging === false ? 'NO' : 'YES') : null, BACKED_UP: 'N',
    NUM_ROWS: stats?.numRows ?? null, BLOCKS: stats?.blocks ?? null, EMPTY_BLOCKS: stats?.emptyBlocks ?? null, AVG_SPACE: stats?.avgSpace ?? null, CHAIN_CNT: stats?.chainCount ?? null, AVG_ROW_LEN: stats?.avgRowLen ?? null,
    DEGREE: String(physical.parallel === 0 ? 'DEFAULT' : physical.parallel ?? 1).padStart(10), INSTANCES: '         1', CACHE: physical.cache === true ? '    Y' : '    N', TABLE_LOCK: 'ENABLED', SAMPLE_SIZE: stats?.sampleSize ?? null, LAST_ANALYZED: stats ? stats.lastAnalyzed.toISOString() : null,
    PARTITIONED: partitioned ? 'YES' : 'NO', IOT_TYPE: iot ? 'IOT' : null, TEMPORARY: temporary ? 'Y' : 'N', SECONDARY: 'N', NESTED: 'NO', BUFFER_POOL: 'DEFAULT', FLASH_CACHE: 'DEFAULT', CELL_FLASH_CACHE: 'DEFAULT',
    ROW_MOVEMENT: t.rowMovement === true ? 'ENABLED' : 'DISABLED', GLOBAL_STATS: stats ? 'YES' : 'NO', USER_STATS: 'NO', DURATION: temporary ? (t.onCommit === 'PRESERVE_ROWS' ? 'SYS$SESSION' : 'SYS$TRANSACTION') : null,
    SKIP_CORRUPT: 'DISABLED', MONITORING: temporary ? 'NO' : 'YES', DEPENDENCIES: 'DISABLED', COMPRESSION: partitioned ? null : comp.enabled ? 'ENABLED' : 'DISABLED', COMPRESS_FOR: comp.for ?? null, DROPPED: 'NO',
    READ_ONLY: partitioned ? 'N/A' : t.readOnly === true ? 'YES' : 'NO', SEGMENT_CREATED: partitioned ? 'N/A' : temporary || segmentCreated ? 'YES' : 'NO', RESULT_CACHE: 'DEFAULT', CLUSTERING: 'NO',
    HAS_IDENTITY: t.columns.some(c => c.identity !== undefined) ? 'YES' : 'NO', CONTAINER_DATA: 'NO', INMEMORY: partitioned ? null : 'DISABLED', DEFAULT_COLLATION: 'USING_NLS_COMP', DUPLICATED: 'N', SYNCHRONOUS_DUPLICATED: 'N',
    SHARDED: 'N', EXTERNALLY_SHARDED: 'N', EXTERNALLY_DUPLICATED: 'N', EXTERNAL: 'NO', HYBRID: 'NO', CONTAINERS_DEFAULT: 'NO', CONTAINER_MAP: 'NO', EXTENDED_DATA_LINK: 'NO', EXTENDED_DATA_LINK_MAP: 'NO', CONTAINER_MAP_OBJECT: 'NO',
    MEMOPTIMIZE_READ: partitioned ? 'N/A' : 'DISABLED', MEMOPTIMIZE_WRITE: partitioned ? 'N/A' : 'DISABLED', HAS_SENSITIVE_COLUMN: 'NO', ADMIT_NULL: 'NO', DATA_LINK_DML_ENABLED: 'NO', LOGICAL_REPLICATION: 'ENABLED',
    STAGING: 'NO', ROW_CHANGE_TRACKING: 'NO', HAS_RESERVABLE_COLUMN: 'NO', POSTCOMMIT_DUPLICATED: 'NO',
  };
}

const TABLES_VIEW = {
  name: 'DBA_TABLES',
  comment: 'Database tables',
  query({ storage, instance }) {
    return queryResult(
      LAYOUT.map(([name, kind, width]) => (kind === 'str' ? col.str(name, width ?? 128) : kind === 'num' ? col.num(name, 20) : col.date(name))),
      storage.getAllTables().map(t => {
        const record = rowOf(t, instance.statistics?.getTableStats(t.schema, t.name) as Parameters<typeof rowOf>[1]);
        return LAYOUT.map(([name]) => record[name] ?? null);
      }),
    );
  },
};

registerView(TABLES_VIEW);
registerView({ ...TABLES_VIEW, name: 'DBA_ALL_TABLES', comment: 'Description of all object and relational tables in the database' });
