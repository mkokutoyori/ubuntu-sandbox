import type { ExternalTableClause } from '../../engine/parser/ASTNode';
import type { StorageRow, TableMeta } from '../../engine/storage/BaseStorage';
import { KUP_ERRORS, ORACLE_ERRORS, oracleError } from '../OracleConfig';
import { oracleFailureAt } from '../OracleFailure';
import { BigDataAccess } from './BigDataAccess';
import { calloutFailure } from './CartridgeFailure';
import { DataPumpAccess } from './DataPumpAccess';
import { EXTERNAL_DRIVERS, type ExternalDefinition, type ExternalDriver } from './ExternalDefinition';
import type { ExternalTableHost } from './ExternalTableHost';
import { LoaderAccess } from './LoaderAccess';

export interface ExternalTablePort extends ExternalTableHost {
  seesDirectory(name: string): boolean;
}

const HADOOP_CONFIGURATION = 'ORACLE_BIGDATA_CONFIG';

const isDriver = (name: string): name is ExternalDriver => (EXTERNAL_DRIVERS as readonly string[]).includes(name);

export class ExternalTables {
  constructor(private readonly port: ExternalTablePort) {}

  define(clause: ExternalTableClause, sql: string, nameOffset: number): ExternalDefinition {
    this.requireDirectories(clause);
    const driver = clause.driver ?? 'ORACLE_LOADER';
    if (!isDriver(driver)) throw oracleFailureAt(nameOffset, ORACLE_ERRORS.ORA_29829);
    return this.altered({ driver, defaultDirectory: null, accessParameters: null, locations: [], rejectLimit: 0 }, clause, sql);
  }

  redefine(definition: ExternalDefinition, clause: ExternalTableClause, sql: string): ExternalDefinition {
    this.requireDirectories(clause);
    return this.altered(definition, clause, sql);
  }

  rows(table: TableMeta, definition: ExternalDefinition, nameOffset: number): StorageRow[] {
    for (const directory of new Set([definition.defaultDirectory, ...definition.locations.map(location => location.directory)])) {
      if (directory !== null) this.requireDirectory(directory, nameOffset);
    }
    switch (definition.driver) {
      case 'ORACLE_LOADER': return new LoaderAccess(this.port, table, definition).rows();
      case 'ORACLE_DATAPUMP': return new DataPumpAccess(this.port, table, definition).rows();
      case 'ORACLE_BIGDATA': return new BigDataAccess(this.port, table, definition).rows();
      default: throw calloutFailure('ODCIEXTTABLEOPEN', oracleError(KUP_ERRORS.DIRECTORY_NOT_FOUND, HADOOP_CONFIGURATION));
    }
  }

  unload(table: Pick<TableMeta, 'name' | 'columns'>, definition: ExternalDefinition, rows: readonly StorageRow[]): void {
    new DataPumpAccess(this.port, table, definition).unload(rows);
  }

  private altered(definition: ExternalDefinition, clause: ExternalTableClause, sql: string): ExternalDefinition {
    return {
      ...definition,
      ...(clause.defaultDirectory === undefined ? {} : { defaultDirectory: clause.defaultDirectory.name }),
      ...(clause.accessParameters === undefined ? {} : { accessParameters: sql.slice(clause.accessParameters.start, clause.accessParameters.end).trim() }),
      ...(clause.locations === undefined ? {} : { locations: clause.locations.map(({ directory, file }) => ({ directory: directory?.name ?? null, file })) }),
      ...(clause.rejectLimit === undefined ? {} : { rejectLimit: clause.rejectLimit }),
    };
  }

  private requireDirectories(clause: ExternalTableClause): void {
    for (const named of [clause.defaultDirectory, ...(clause.locations ?? []).map(location => location.directory)]) {
      if (named !== undefined) this.requireDirectory(named.name, named.offset);
    }
  }

  private requireDirectory(name: string, offset: number): void {
    if (this.port.directoryPath(name) === undefined || !this.port.seesDirectory(name)) throw oracleFailureAt(offset, ORACLE_ERRORS.ORA_06564, name);
  }
}
