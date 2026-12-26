export type ExternalDriver = 'ORACLE_LOADER' | 'ORACLE_DATAPUMP' | 'ORACLE_HIVE' | 'ORACLE_HDFS' | 'ORACLE_BIGDATA';

export const EXTERNAL_DRIVERS: readonly ExternalDriver[] = ['ORACLE_LOADER', 'ORACLE_DATAPUMP', 'ORACLE_HIVE', 'ORACLE_HDFS', 'ORACLE_BIGDATA'];

export interface ExternalLocation {
  readonly directory: string | null;
  readonly file: string;
}

export interface ExternalDefinition {
  readonly driver: ExternalDriver;
  readonly defaultDirectory: string | null;
  readonly accessParameters: string | null;
  readonly locations: readonly ExternalLocation[];
  readonly rejectLimit: number | 'UNLIMITED';
}
