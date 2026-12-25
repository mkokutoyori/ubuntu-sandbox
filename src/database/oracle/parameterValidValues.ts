import type { ParameterValueForm } from '../engine/parser/ASTNode';
import { ORACLE_ERRORS } from './OracleConfig';
import { oracleFailure } from './OracleFailure';
import { BOOLEAN_PARAMETER, INTEGER_PARAMETER, LARGEST_INTEGER, parameterBytes } from './views/_params';

export interface EnumeratedParameter {
  readonly name: string;
  readonly values: readonly string[];
  readonly defaultValue: string | null;
}

type Row = readonly [name: string, values: readonly string[], defaultValue?: string];

const ARCHIVE_DESTINATION_COUNT = 31;

const ROWS: readonly Row[] = [
  ['adg_account_info_tracking', ['LOCAL', 'GLOBAL'], 'LOCAL'],
  ['approx_for_percentile', ['NONE', 'PERCENTILE_CONT', 'PERCENTILE_DISC', 'ALL', 'PERCENTILE_CONT DETERMINISTIC', 'PERCENTILE_DISC DETERMINISTIC', 'ALL DETERMINISTIC']],
  ['audit_trail', ['DB', 'OS', 'NONE', 'XML', 'EXTENDED']],
  ['background_core_dump', ['FULL', 'PARTIAL']],
  ['cell_offload_compaction', ['LOW', 'MEDIUM', 'HIGH', 'ADAPTIVE'], 'ADAPTIVE'],
  ['cell_offload_plan_display', ['NEVER', 'ALWAYS', 'AUTO'], 'AUTO'],
  ['client_statistics_level', ['TYPICAL', 'OFF'], 'TYPICAL'],
  ['control_management_pack_access', ['NONE', 'DIAGNOSTIC', 'DIAGNOSTIC+TUNING'], 'DIAGNOSTIC+TUNING'],
  ['cursor_bind_capture_destination', ['OFF', 'MEMORY', 'MEMORY+DISK']],
  ['cursor_invalidation', ['DEFERRED', 'IMMEDIATE'], 'IMMEDIATE'],
  ['cursor_sharing', ['FORCE', 'EXACT', 'SIMILAR'], 'EXACT'],
  ['db_block_checking', ['FALSE', 'OFF', 'LOW', 'MEDIUM', 'TRUE', 'FULL'], 'FALSE'],
  ['db_block_checksum', ['OFF', 'FALSE', 'TYPICAL', 'TRUE', 'FULL'], 'TYPICAL'],
  ['db_cache_advice', ['OFF', 'READY', 'ON'], 'OFF'],
  ['db_index_compression_inheritance', ['TABLESPACE', 'TABLE', 'ALL', 'NONE'], 'NONE'],
  ['db_lost_write_protect', ['NONE', 'TYPICAL', 'FULL'], 'NONE'],
  ['db_securefile', ['NEVER', 'IGNORE', 'PERMITTED', 'ALWAYS', 'PREFERRED', 'FORCE'], 'PERMITTED'],
  ['db_ultra_safe', ['OFF', 'DATA_ONLY', 'DATA_AND_INDEX'], 'OFF'],
  ['default_sharing', ['NONE', 'METADATA', 'OBJECT', 'DATA', 'EXTENDED DATA']],
  ['encrypt_new_tablespaces', ['CLOUD_ONLY', 'ALWAYS', 'DDL'], 'CLOUD_ONLY'],
  ['fast_start_parallel_rollback', ['FALSE', 'LOW', 'HIGH'], 'LOW'],
  ['filesystemio_options', ['ASYNCH', 'DIRECTIO', 'SETALL', 'NONE']],
  ['heat_map', ['ON', 'OFF'], 'OFF'],
  ['inmemory_automatic_level', ['LOW', 'MEDIUM', 'HIGH', 'OFF'], 'OFF'],
  ['inmemory_expressions_usage', ['STATIC_ONLY', 'DYNAMIC_ONLY', 'ENABLE', 'DISABLE'], 'ENABLE'],
  ['inmemory_force', ['OFF', 'DEFAULT'], 'DEFAULT'],
  ['inmemory_optimized_arithmetic', ['ENABLE', 'DISABLE'], 'DISABLE'],
  ['inmemory_prefer_xmem_memcompress', ['NO MEMCOMPRESS', 'FOR DML', 'FOR QUERY LOW', 'FOR QUERY HIGH', 'FOR CAPACITY LOW', 'FOR CAPACITY HIGH', 'NO MEMCOMPRESS', 'FOR DML', 'FOR QUERY LOW', 'FOR QUERY HIGH', 'FOR CAPACITY LOW', 'FOR CAPACITY HIGH']],
  ['inmemory_prefer_xmem_priority', ['NONE', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL', 'NONE', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL']],
  ['inmemory_query', ['ENABLE', 'DISABLE'], 'ENABLE'],
  ['inmemory_virtual_columns', ['ENABLE', 'MANUAL', 'DISABLE'], 'MANUAL'],
  ['instance_mode', ['READ-WRITE', 'READ-ONLY', 'READ-MOSTLY']],
  ['instance_type', ['RDBMS', 'ASM', 'ASMPROXY', 'ASMIOSERVER'], 'RDBMS'],
  ['java_restrict', ['OS,AWT', 'AWT,OS', 'OS', 'AWT', 'NONE']],
  ['ldap_directory_access', ['NONE', 'PASSWORD', 'SSL', 'PASSWORD_XS', 'SSL_XS'], 'NONE'],
  ['ldap_directory_sysauth', ['YES', 'NO']],
  ['max_string_size', ['STANDARD', 'EXTENDED'], 'STANDARD'],
  ['multishard_query_data_consistency', ['STRONG', 'SHARD_LOCAL', 'DELAYED_STANDBY_ALLOWED']],
  ['multishard_query_partial_results', ['NOT ALLOWED', 'ALLOWED']],
  ['nls_comp', ['BINARY', 'LINGUISTIC', 'ANSI'], 'BINARY'],
  ['nls_length_semantics', ['BYTE', 'CHAR'], 'BYTE'],
  ['nls_nchar_conv_excp', ['FALSE', 'TRUE'], 'FALSE'],
  ['optimizer_features_enable', ['8.0.0', '8.0.3', '8.0.4', '8.0.5', '8.0.6', '8.0.7', '8.1.0', '8.1.3', '8.1.4', '8.1.5', '8.1.6', '8.1.7', '9.0.0', '9.0.1', '9.2.0', '9.2.0.8', '10.1.0', '10.1.0.3', '10.1.0.4', '10.1.0.5', '10.2.0.1', '10.2.0.2', '10.2.0.3', '10.2.0.4', '10.2.0.5', '11.1.0.6', '11.1.0.7', '11.2.0.1', '11.2.0.2', '11.2.0.3', '11.2.0.4', '12.1.0.1', '12.1.0.2', '12.2.0.1', '18.1.0', '19.1.0', '19.1.0.1'], '19.1.0'],
  ['optimizer_mode', ['RULE', 'CHOOSE', 'ALL_ROWS', 'FIRST_ROWS', 'FIRST_ROWS_1', 'FIRST_ROWS_10', 'FIRST_ROWS_100', 'FIRST_ROWS_1000']],
  ['parallel_degree_policy', ['MANUAL', 'LIMITED', 'AUTO', 'ADAPTIVE'], 'MANUAL'],
  ['plsql_code_type', ['INTERPRETED', 'NATIVE'], 'INTERPRETED'],
  ['query_rewrite_enabled', ['FALSE', 'TRUE', 'FORCE']],
  ['query_rewrite_integrity', ['ENFORCED', 'TRUSTED', 'STALE_TOLERATED']],
  ['recyclebin', ['ON', 'OFF']],
  ['remote_dependencies_mode', ['TIMESTAMP', 'SIGNATURE']],
  ['remote_login_passwordfile', ['SHARED', 'EXCLUSIVE', 'NONE']],
  ['result_cache_mode', ['AUTO', 'MANUAL', 'FORCE'], 'MANUAL'],
  ['sec_protocol_error_trace_action', ['NONE', 'TRACE', 'LOG', 'ALERT'], 'TRACE'],
  ['serial_reuse', ['DISABLE', 'ALL', 'SELECT', 'DML', 'PLSQL', 'FORCE']],
  ['shadow_core_dump', ['NONE', 'FULL', 'PARTIAL']],
  ['standby_db_preserve_states', ['ALL', 'NONE', 'SESSION', 'BUFFER'], 'NONE'],
  ['standby_file_management', ['AUTO', 'MANUAL'], 'MANUAL'],
  ['star_transformation_enabled', ['FALSE', 'TRUE', 'TEMP_DISABLE'], 'FALSE'],
  ['statistics_level', ['BASIC', 'TYPICAL', 'ALL'], 'TYPICAL'],
  ['use_large_pages', ['TRUE', 'AUTO', 'ONLY', 'FALSE', 'AUTO_ONLY'], 'TRUE'],
  ['workarea_size_policy', ['MANUAL', 'AUTO'], 'AUTO'],
  ['xml_db_events', ['ENABLE', 'DISABLE']],
  ...Array.from({ length: ARCHIVE_DESTINATION_COUNT }, (_, index): Row => [`log_archive_dest_state_${index + 1}`, ['ENABLE', 'DEFER', 'RESET', 'ALTERNATE'], 'ENABLE']),
];

export const ENUMERATED_PARAMETERS: readonly EnumeratedParameter[] = ROWS.map(([name, values, defaultValue]) => ({ name, values, defaultValue: defaultValue ?? null }));

const NAMED_IN_LOWER_CASE: ReadonlySet<string> = new Set([
  'approx_for_percentile', 'default_sharing', 'multishard_query_data_consistency', 'multishard_query_partial_results', 'optimizer_mode',
  'query_rewrite_enabled', 'query_rewrite_integrity', 'recyclebin', 'remote_dependencies_mode', 'xml_db_events',
]);

const BOUNDS: ReadonlyMap<string, readonly [lowest: number, highest: number]> = new Map([
  ['aq_tm_processes', [0, 40]],
  ['autotask_max_active_pdbs', [0, 4098]],
  ['awr_pdb_max_parallel_slaves', [1, 30]],
  ['containers_parallel_degree', [2, 65535]],
  ['control_file_record_keep_time', [0, 365]],
  ['data_guard_max_io_time', [10, 7200]],
  ['data_guard_max_longio_time', [10, 7200]],
  ['ddl_lock_timeout', [0, 1000000]],
  ['global_txn_processes', [0, 20]],
  ['inmemory_max_populate_servers', [0, 1024]],
  ['inmemory_trickle_repopulate_servers_percent', [0, 50]],
  ['job_queue_processes', [0, 4000]],
  ['log_archive_max_processes', [1, 30]],
  ['log_archive_min_succeed_dest', [1, 31]],
  ['log_archive_trace', [0, 131071]],
  ['ofs_threads', [2, 128]],
  ['open_cursors', [0, 65535]],
  ['optimizer_dynamic_sampling', [0, 11]],
  ['optimizer_index_caching', [0, 100]],
  ['optimizer_index_cost_adj', [1, 10000]],
  ['parallel_max_servers', [0, 32767]],
  ['parallel_min_percent', [0, 100]],
  ['parallel_threads_per_cpu', [0, 255]],
  ['plsql_optimize_level', [0, 3]],
  ['sessions', [1, 65535]],
]);

const REFUSING_ANOTHER_VALUE: ReadonlySet<string> = new Set([
  'approx_for_percentile', 'cell_offload_compaction', 'cell_offload_plan_display', 'cursor_invalidation', 'cursor_sharing', 'db_index_compression_inheritance',
  'db_securefile', 'default_sharing', 'heat_map', 'inmemory_query', 'multishard_query_data_consistency', 'multishard_query_partial_results',
  'optimizer_features_enable', 'optimizer_mode', 'parallel_degree_policy', 'plsql_code_type', 'query_rewrite_enabled', 'query_rewrite_integrity', 'recyclebin',
  'remote_dependencies_mode', 'result_cache_mode', 'star_transformation_enabled', 'statistics_level', 'workarea_size_policy', 'xml_db_events',
]);

export function valuesRefusingOthers(name: string): string[] | null {
  const key = name.toLowerCase();
  const parameter = REFUSING_ANOTHER_VALUE.has(key) ? ENUMERATED_PARAMETERS.find(entry => entry.name === key) : undefined;
  if (parameter === undefined) return null;
  return [...parameter.values].reverse().map(value => (NAMED_IN_LOWER_CASE.has(key) ? value.toLowerCase() : value));
}

export function misspelledParameterValue(type: number, given: string, writtenAs: ParameterValueForm | undefined): string | null {
  if (type === INTEGER_PARAMETER) {
    const whole = writtenAs === 'number' && /^\d+[KMGT]?$/i.test(given) && Number.parseInt(given, 10) <= LARGEST_INTEGER;
    return whole ? null : ORACLE_ERRORS.ORA_02017;
  }
  if (type === BOOLEAN_PARAMETER) return writtenAs === 'word' && /^(?:TRUE|FALSE)$/i.test(given) ? null : ORACLE_ERRORS.ORA_00922;
  return null;
}

export function requirePermittedValue(name: string, type: number, given: string): void {
  const bounds = type === INTEGER_PARAMETER ? BOUNDS.get(name.toLowerCase()) : undefined;
  const value = bounds === undefined ? 0 : Number(parameterBytes(given));
  if (bounds !== undefined && (value < bounds[0] || value > bounds[1])) {
    throw oracleFailure(ORACLE_ERRORS.ORA_00068, given, name.toLowerCase(), String(bounds[0]), String(bounds[1]));
  }
  const allowed = valuesRefusingOthers(name);
  if (allowed !== null && !allowed.some(entry => entry.toUpperCase() === given.toUpperCase())) {
    throw oracleFailure(ORACLE_ERRORS.ORA_00096, given, name.toLowerCase(), allowed.join(', '));
  }
}
