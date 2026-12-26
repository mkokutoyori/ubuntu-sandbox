import { col } from './_columns';
import { degreeText } from './_parallelDegree';
import { queryResult } from '../../engine/executor/ResultSet';
import { hashFunctionOf } from '../clusters/ClusterRules';
import { parseSize } from './_fileSize';
import { registerView } from './registry';

const DEFAULT_INITIAL_EXTENT = 65536;
const DEFAULT_NEXT_EXTENT = 1048576;
const MAXIMUM_EXTENTS = 2147483645;
const flag = (on: boolean | undefined): string => (on ? 'Y' : 'N').padStart(5);

registerView({
  name: 'DBA_CLUSTERS',
  comment: 'Description of all clusters in the database',
  query({ storage }) {
    return queryResult(
      [
        col.str('OWNER', 128), col.str('CLUSTER_NAME', 128), col.str('TABLESPACE_NAME', 30), col.num('PCT_FREE'), col.num('PCT_USED'), col.num('KEY_SIZE'), col.num('INI_TRANS'),
        col.num('MAX_TRANS'), col.num('INITIAL_EXTENT'), col.num('NEXT_EXTENT'), col.num('MIN_EXTENTS'), col.num('MAX_EXTENTS'), col.num('PCT_INCREASE'), col.num('FREELISTS'),
        col.num('FREELIST_GROUPS'), col.num('AVG_BLOCKS_PER_KEY'), col.str('CLUSTER_TYPE', 5), col.str('FUNCTION', 15), col.num('HASHKEYS'), col.str('DEGREE', 10), col.str('INSTANCES', 10),
        col.str('CACHE', 5), col.str('BUFFER_POOL', 7), col.str('FLASH_CACHE', 7), col.str('CELL_FLASH_CACHE', 7), col.str('SINGLE_TABLE', 5), col.str('DEPENDENCIES', 8),
      ],
      storage.getAllClusters().map(cluster => {
        const { physical = {} } = cluster;
        const freelistManaged = storage.usesFreelists(cluster.tablespace);
        return [
          cluster.schema, cluster.name, cluster.tablespace, physical.pctFree ?? 10, freelistManaged ? physical.pctUsed ?? 40 : null, cluster.size ?? null, physical.initTrans ?? 2,
          physical.maxTrans ?? 255, parseSize(physical.initial) || DEFAULT_INITIAL_EXTENT, parseSize(physical.next) || DEFAULT_NEXT_EXTENT, 1, MAXIMUM_EXTENTS, null, freelistManaged ? 1 : null,
          freelistManaged ? 1 : null, null, cluster.hashKeys === undefined ? 'INDEX' : 'HASH', hashFunctionOf(cluster), cluster.hashKeys ?? 0,
          degreeText(physical.parallel).padStart(10), degreeText(physical.parallelInstances).padStart(10), flag(physical.cache), 'DEFAULT', 'DEFAULT', 'DEFAULT', flag(cluster.singleTable), 'DISABLED',
        ];
      }),
    );
  },
});

registerView({
  name: 'DBA_CLU_COLUMNS',
  comment: 'Mapping of table columns to cluster columns',
  query({ storage }) {
    const rows = storage.getAllTables().flatMap(table => {
      const placed = table.cluster;
      const cluster = placed === undefined ? undefined : storage.getCluster(placed.schema, placed.name);
      return cluster === undefined ? [] : cluster.columns.map((column, position) => [cluster.schema, cluster.name, column.name, table.name, placed!.columns[position]]);
    });
    return queryResult([col.str('OWNER', 128), col.str('CLUSTER_NAME', 128), col.str('CLU_COLUMN_NAME', 128), col.str('TABLE_NAME', 128), col.str('TAB_COLUMN_NAME', 4000)], rows);
  },
});

registerView({
  name: 'DBA_CLUSTER_HASH_EXPRESSIONS',
  comment: 'Hash functions for all clusters',
  query({ storage }) {
    return queryResult(
      [col.str('OWNER', 128), col.str('CLUSTER_NAME', 128), col.long('HASH_EXPRESSION')],
      storage.getAllClusters().filter(cluster => hashFunctionOf(cluster) === 'HASH EXPRESSION').map(cluster => [cluster.schema, cluster.name, cluster.hashExpression!]),
    );
  },
});
