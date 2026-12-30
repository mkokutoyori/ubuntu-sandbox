import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2 } from '../../engine/catalog/DataType';
import { registerView } from './registry';

const OPTIONS: readonly string[] = [
  'Partitioning', 'Objects', 'Real Application Clusters', 'Advanced replication', 'Bit-mapped indexes', 'Connection multiplexing',
  'Connection pooling', 'Database queuing', 'Incremental backup and recovery', 'Instead-of triggers', 'Parallel backup and recovery',
  'Parallel execution', 'Parallel load', 'Point-in-time tablespace recovery', 'Fine-grained access control',
  'Proxy authentication/authorization', 'Change Data Capture', 'Plan Stability', 'Online Index Build', 'Coalesce Index', 'Managed Standby',
  'Materialized view rewrite', 'Database resource manager', 'Spatial', 'Automatic Storage Management', 'Export transportable tablespaces',
  'Transparent Application Failover', 'Fast-Start Fault Recovery', 'Sample Scan', 'Duplexed backups', 'Java', 'OLAP Window Functions',
  'Block Media Recovery', 'Fine-grained Auditing', 'Application Role', 'Enterprise User Security', 'Oracle Data Guard',
  'Oracle Label Security', 'OLAP', 'Basic Compression', 'Join index', 'Trial Recovery', 'Advanced Analytics', 'Online Redefinition',
  'Streams Capture', 'File Mapping', 'Block Change Tracking', 'Flashback Table', 'Flashback Database', 'Transparent Data Encryption',
  'Backup Encryption', 'Unused Block Compression', 'Oracle Database Vault', 'Result Cache', 'SQL Plan Management',
  'SecureFiles Encryption', 'Real Application Testing', 'Flashback Data Archive', 'DICOM', 'Active Data Guard', 'Server Flash Cache',
  'Advanced Compression', 'XStream', 'Deferred Segment Creation', 'Unified Auditing', 'Management Database', 'I/O Server',
  'ASM Proxy Instance', 'Exadata Discovery', 'Data Mining', 'Global Data Services', 'Adaptive Execution Plans', 'Table Clustering',
  'Zone Maps', 'Real Application Security', 'Privilege Analysis', 'Data Redaction', 'Cross Transportable Backups',
  'Cache Fusion Lock Accelerator', 'Snapshot time recovery', 'Heat Map', 'Automatic Data Optimization',
  'Transparent Sensitive Data Protection', 'In-Memory Column Store', 'Advanced Index Compression', 'In-Memory Aggregation',
  'Centrally Managed User',
];

const NOT_LINKED: ReadonlySet<string> = new Set(['Real Application Clusters', 'Automatic Storage Management', 'Oracle Label Security', 'Oracle Database Vault', 'Unified Auditing', 'Management Database', 'I/O Server', 'ASM Proxy Instance']);

registerView({
  name: 'V$OPTION',
  comment: 'Database options',
  query() {
    return queryResult(
      [{ name: 'PARAMETER', dataType: oracleVarchar2(64) }, { name: 'VALUE', dataType: oracleVarchar2(64) }],
      OPTIONS.map(option => [option, NOT_LINKED.has(option) ? 'FALSE' : 'TRUE']),
    );
  },
});
