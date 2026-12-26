import { emptyResult, type ResultSet } from '../../engine/executor/ResultSet';
import type {
  AlterClusterStatement, AlterIndexStatement, AnalyzeStatement, ClusterColumnDefinition, ClusterPlacement, ClusterTarget, CreateClusterStatement, CreateIndexStatement, DropClusterStatement,
  SegmentSpaceChange, TruncateClusterStatement,
} from '../../engine/parser/ASTNode';
import type { ClusterMeta, ColumnMeta, IndexMeta, StorageRow, TableMeta } from '../../engine/storage/BaseStorage';
import type { OracleCatalog } from '../OracleCatalog';
import { ORACLE_ERRORS } from '../OracleConfig';
import { oracleFailureAt } from '../OracleFailure';
import type { OracleStorage } from '../OracleStorage';
import type { StatisticsManager } from '../statistics/StatisticsManager';
import type { PrivilegeEnforcer } from '../security/PrivilegeEnforcer';
import { allocatedHashKeys, hashKeysPerBlock, isPlainInteger, MAXIMUM_CLUSTER_KEY_LENGTH, MAXIMUM_HASH_KEYS_PER_BLOCK, sameColumnType } from './ClusterRules';
import { dataLengthOf } from '../views/dba_tab_columns';

const MINIMUM_SEGMENT_BLOCKS = 8;

export interface ClusterDeps {
  storage: OracleStorage;
  catalog: OracleCatalog;
  privileges: PrivilegeEnforcer;
  resolveSchema(written: string | undefined): string;
  defaultTablespaceOf(schema: string): string;
  requireTablespace(name: string | undefined, offset?: number): void;
  requireRoom(schema: string, tablespace: string, blocks: number): void;
  typeOf(column: ClusterColumnDefinition): ColumnMeta['dataType'];
  indexAttributes(statement: CreateIndexStatement): Partial<IndexMeta>;
  releaseForeignKeysOn(schema: string, table: string, cascade: boolean): void;
  emptyTable(schema: string, table: string, keepsExtents: boolean): void;
  changeSpace(cluster: ClusterMeta, change: SegmentSpaceChange): void;
}

export class ClusterExecutor {
  constructor(private readonly deps: ClusterDeps) {}

  create(statement: CreateClusterStatement): ResultSet {
    const { storage, catalog, privileges } = this.deps;
    const schema = this.deps.resolveSchema(statement.schema);
    const name = statement.name.toUpperCase();
    if (!catalog.userExists(schema)) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_01918, schema);
    privileges.requireCreatePrivilege(schema, 'CREATE CLUSTER', 'CREATE ANY CLUSTER');
    const columns = this.columnsOf(statement);
    if (storage.getCluster(schema, name) !== undefined) throw oracleFailureAt(statement.nameOffset, ORACLE_ERRORS.ORA_00955);
    this.deps.requireTablespace(statement.tablespace?.name, statement.tablespace?.offset);
    this.requireHashKey(statement, columns);
    const tablespace = (statement.tablespace?.name ?? this.deps.defaultTablespaceOf(schema)).toUpperCase();
    this.deps.requireRoom(schema, tablespace, MINIMUM_SEGMENT_BLOCKS);
    storage.createCluster({
      schema, name, columns, tablespace,
      ...(statement.size === undefined ? {} : { size: statement.size }),
      ...(statement.hashKeys === undefined ? {} : { hashKeys: allocatedHashKeys(statement.hashKeys) }),
      ...(statement.hashExpression === undefined ? {} : { hashExpression: statement.hashExpression }),
      ...(statement.singleTable ? { singleTable: true } : {}),
      ...(statement.physical === undefined ? {} : { physical: statement.physical }),
    });
    return emptyResult('Cluster created.');
  }

  private columnsOf(statement: CreateClusterStatement): ClusterMeta['columns'] {
    const seen = new Set<string>();
    const columns = statement.columns.map(column => {
      const name = column.name.toUpperCase();
      const type = column.dataType.name.toUpperCase();
      if (seen.has(name)) throw oracleFailureAt(column.position.offset, ORACLE_ERRORS.ORA_00957);
      seen.add(name);
      if (type === 'LONG' || type === 'LONG RAW') throw oracleFailureAt(column.position.offset, ORACLE_ERRORS.ORA_00997);
      if (/^(?:N?CLOB|BLOB|BFILE|XMLTYPE)$/.test(type)) throw oracleFailureAt(column.position.offset, ORACLE_ERRORS.ORA_02335);
      return { name, dataType: this.deps.typeOf(column), ...(column.sort ? { sort: true } : {}) };
    });
    const keyLength = columns.reduce((total, column) => total + (dataLengthOf(column.dataType) ?? 0), 0);
    if (keyLength > MAXIMUM_CLUSTER_KEY_LENGTH) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_01450, String(MAXIMUM_CLUSTER_KEY_LENGTH));
    return columns;
  }

  private requireHashKey(statement: CreateClusterStatement, columns: ClusterMeta['columns']): void {
    const keysPerBlock = statement.hashKeys === undefined || !statement.size ? 1 : hashKeysPerBlock(statement.size);
    if (keysPerBlock > MAXIMUM_HASH_KEYS_PER_BLOCK) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_02454, String(keysPerBlock), String(MAXIMUM_HASH_KEYS_PER_BLOCK));
    if (columns.every(column => column.sort)) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_39601);
    const hashed = columns.find(column => column.name === statement.hashExpression?.trim().toUpperCase());
    if (hashed !== undefined && !isPlainInteger(hashed.dataType)) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_02456);
  }

  alter(statement: AlterClusterStatement): ResultSet {
    const cluster = this.changeable(statement, 'ALTER ANY CLUSTER', 0);
    if (cluster.hashKeys !== undefined && (statement.size !== undefined || statement.physical?.initTrans !== undefined)) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_02466);
    if (statement.size !== undefined) cluster.size = statement.size;
    if (statement.space !== undefined) this.deps.changeSpace(cluster, statement.space);
    if (statement.physical !== undefined) cluster.physical = { ...cluster.physical, ...statement.physical };
    return emptyResult('Cluster altered.');
  }

  drop(statement: DropClusterStatement): ResultSet {
    const { storage, catalog } = this.deps;
    const cluster = this.changeable(statement, 'DROP ANY CLUSTER', 0);
    const tables = storage.tablesOfCluster(cluster.schema, cluster.name);
    if (tables.length > 0 && !statement.includingTables) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_00951);
    for (const table of tables) this.deps.releaseForeignKeysOn(table.schema, table.name, statement.cascadeConstraints === true);
    for (const table of tables) {
      catalog.invalidateDependentsOf(table.schema, table.name);
      storage.dropTable(table.schema, table.name);
      catalog.forgetObjectPrivileges(table.schema, table.name);
    }
    storage.dropCluster(cluster.schema, cluster.name);
    return emptyResult('Cluster dropped.');
  }

  truncate(statement: TruncateClusterStatement): ResultSet {
    const cluster = this.changeable(statement, 'DROP ANY TABLE', statement.nameOffset);
    if (cluster.hashKeys !== undefined) throw oracleFailureAt(statement.nameOffset, ORACLE_ERRORS.ORA_03293);
    for (const table of this.deps.storage.tablesOfCluster(cluster.schema, cluster.name)) this.deps.emptyTable(table.schema, table.name, statement.reuseStorage === true);
    return emptyResult('Cluster truncated.');
  }

  private changeable(target: ClusterTarget, anyPrivilege: string, offset: number, hidden: string = ORACLE_ERRORS.ORA_00943): ClusterMeta {
    const schema = this.deps.resolveSchema(target.schema);
    const cluster = this.deps.storage.getCluster(schema, target.name.toUpperCase());
    if (cluster === undefined) throw oracleFailureAt(offset, ORACLE_ERRORS.ORA_00943);
    if (!this.deps.privileges.mayChangeObject(schema, cluster.name, anyPrivilege)) throw oracleFailureAt(offset, hidden);
    return cluster;
  }

  createIndex(statement: CreateIndexStatement, target: ClusterTarget): ResultSet {
    const { storage, privileges } = this.deps;
    const cluster = this.changeable(target, 'CREATE ANY INDEX', target.nameOffset, ORACLE_ERRORS.ORA_00942);
    const schema = this.deps.resolveSchema(statement.schema);
    if (schema !== cluster.schema) privileges.requireCreatePrivilege(schema, 'CREATE ANY INDEX', 'CREATE ANY INDEX');
    if (statement.online) throw oracleFailureAt(target.nameOffset, ORACLE_ERRORS.ORA_08108);
    if (cluster.hashKeys !== undefined) throw oracleFailureAt(target.nameOffset, ORACLE_ERRORS.ORA_02460);
    if (storage.clusterIndexOf(cluster.schema, cluster.name) !== undefined) throw oracleFailureAt(target.nameOffset, ORACLE_ERRORS.ORA_02033);
    const name = statement.name.toUpperCase();
    if (storage.getIndexes(schema).some(index => index.name === name)) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_00955);
    this.deps.requireTablespace(statement.tablespace);
    const tablespace = statement.tablespace?.toUpperCase() ?? this.deps.defaultTablespaceOf(schema);
    this.deps.requireRoom(schema, tablespace, MINIMUM_SEGMENT_BLOCKS);
    storage.createIndex(schema, {
      ...this.deps.indexAttributes(statement), name, tableName: cluster.name, tableSchema: cluster.schema, columns: cluster.columns.map(column => column.name),
      unique: true, onCluster: true, tablespace, ...(this.holdsRows(cluster) ? { computedAtBuild: true } : {}), ...(statement.reverse ? { reverse: true } : {}), ...(statement.visible === false ? { visible: false } : {}),
    });
    return emptyResult('Index created.');
  }

  analyze(statement: AnalyzeStatement, statistics: StatisticsManager): void {
    const { storage } = this.deps;
    const cluster = this.changeable(statement, 'ANALYZE ANY', statement.nameOffset);
    const built = storage.clusterIndexOf(cluster.schema, cluster.name);
    const tables = storage.tablesOfCluster(cluster.schema, cluster.name);
    if (statement.action === 'COMPUTE_STATISTICS' || statement.action === 'ESTIMATE_STATISTICS') {
      for (const table of tables) statistics.gatherTableStats(table.schema, table.name, 1.0, undefined, true);
      if (built !== undefined) statistics.gatherClusterIndexStats(built.owner, cluster, built.index, this.keysOf(tables));
    } else if (statement.action === 'DELETE_STATISTICS') {
      for (const table of tables) statistics.deleteTableStats(table.schema, table.name);
      if (built !== undefined) statistics.deleteIndexStats(built.owner, built.index.name);
    }
  }

  private keysOf(tables: readonly TableMeta[]): StorageRow[] {
    const keys = new Map<string, StorageRow>();
    for (const table of tables) {
      const placed = table.cluster!.columns.map(name => table.columns.findIndex(column => column.name === name));
      for (const row of this.deps.storage.getRows(table.schema, table.name)) {
        const key = placed.map(position => row[position]);
        keys.set(JSON.stringify(key), key);
      }
    }
    return [...keys.values()];
  }

  private holdsRows(cluster: ClusterMeta): boolean {
    return this.deps.storage.tablesOfCluster(cluster.schema, cluster.name).some(table => this.deps.storage.getRows(table.schema, table.name).length > 0);
  }

  alterIndex(statement: AlterIndexStatement, index: IndexMeta, clusterSchema: string): boolean {
    if (statement.action === 'VISIBLE' || statement.action === 'INVISIBLE') throw oracleFailureAt(0, ORACLE_ERRORS.ORA_14142);
    if (statement.action !== 'REBUILD') return false;
    if (statement.online) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_08108);
    this.deps.requireTablespace(statement.tablespace, statement.tablespaceAt);
    if (statement.tablespace !== undefined) index.tablespace = statement.tablespace.toUpperCase();
    if (statement.reverse !== undefined) index.reverse = statement.reverse;
    index.unusable = false;
    index.computedAtBuild = this.holdsRows(this.deps.storage.getCluster(clusterSchema, index.tableName)!);
    delete index.heldExtents;
    return true;
  }

  requirePlacementPrivilege(placement: ClusterPlacement): void {
    const schema = this.deps.resolveSchema(placement.schema);
    const name = placement.name.toUpperCase();
    if (this.deps.storage.getCluster(schema, name) === undefined) return;
    if (!this.deps.privileges.mayChangeObject(schema, name, 'CREATE ANY TABLE')) throw oracleFailureAt(placement.nameOffset, ORACLE_ERRORS.ORA_01031);
  }

  placementOf(placement: ClusterPlacement, table: Pick<TableMeta, 'columns' | 'temporary'>): Pick<TableMeta, 'cluster' | 'tablespace'> {
    const { storage } = this.deps;
    const schema = this.deps.resolveSchema(placement.schema);
    const cluster = storage.getCluster(schema, placement.name.toUpperCase());
    if (table.temporary) throw oracleFailureAt(placement.nameOffset, ORACLE_ERRORS.ORA_14451);
    if (cluster === undefined) throw oracleFailureAt(placement.nameOffset, ORACLE_ERRORS.ORA_00943);
    if (cluster.singleTable && storage.tablesOfCluster(schema, cluster.name).length > 0) throw oracleFailureAt(placement.nameOffset, ORACLE_ERRORS.ORA_25136);
    const names = placement.columns.map(column => column.name.toUpperCase());
    const repeated = names.findIndex((name, position) => names.indexOf(name) < position);
    if (placement.columns.length !== cluster.columns.length) throw oracleFailureAt(placement.nameOffset, ORACLE_ERRORS.ORA_00944);
    if (repeated >= 0) throw oracleFailureAt(placement.columns[repeated].offset, ORACLE_ERRORS.ORA_00957);
    placement.columns.forEach(({ offset }, position) => {
      const column = table.columns.find(candidate => candidate.name === names[position]);
      if (column === undefined) throw oracleFailureAt(offset, ORACLE_ERRORS.ORA_00945);
      if (!sameColumnType(column.dataType, cluster.columns[position].dataType)) throw oracleFailureAt(offset, ORACLE_ERRORS.ORA_01753);
    });
    return { cluster: { schema, name: cluster.name, columns: names }, tablespace: cluster.tablespace };
  }

  requireUsable(table: TableMeta, offset: number): void {
    if (table.cluster === undefined) return;
    const cluster = this.deps.storage.getCluster(table.cluster.schema, table.cluster.name);
    if (cluster === undefined || cluster.hashKeys !== undefined || this.deps.storage.clusterIndexOf(cluster.schema, cluster.name) !== undefined) return;
    throw oracleFailureAt(offset, ORACLE_ERRORS.ORA_02032);
  }
}
