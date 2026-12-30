/**
 * Shared parameter metadata for V$PARAMETER / V$SPPARAMETER views.
 *
 * `PARAMETER_DESCRIPTIONS` feeds the DESCRIPTION column; `paramType`
 * maps a value to Oracle's numeric TYPE code. Kept next to the views
 * that use it so each view file is self-contained.
 */

/** Parameter descriptions for V$PARAMETER.DESCRIPTION column. */
export const PARAMETER_DESCRIPTIONS: Record<string, string> = {
  db_name: 'Database name specified in CREATE DATABASE',
  db_domain: 'Directory path prefix for global database name',
  db_unique_name: 'Unique database name',
  db_block_size: 'Size of database block in bytes',
  db_cache_size: 'Size of DEFAULT buffer pool for standard blocks',
  shared_pool_size: 'Size of shared pool in bytes',
  sga_target: 'Target size of SGA',
  sga_max_size: 'Maximum size of SGA for the instance',
  pga_aggregate_target: 'Target size for aggregate PGA memory',
  memory_target: 'Target memory size (SGA+PGA)',
  memory_max_target: 'Maximum memory size for auto memory management',
  processes: 'Max number of user processes',
  sessions: 'Max number of sessions',
  open_cursors: 'Max number of open cursors per session',
  undo_management: 'Instance runs in SMU or Auto Undo mode',
  undo_tablespace: 'Undo tablespace name for auto undo management',
  undo_retention: 'Undo retention in seconds',
  compatible: 'Database will be completely compatible with this release',
  audit_trail: 'Enable system auditing',
  audit_file_dest: 'Directory for audit trail files',
  diagnostic_dest: 'Diagnostic base directory',
  control_files: 'Control file name list',
  log_archive_dest_1: 'Primary archive log destination',
  log_archive_format: 'Archive log file name format',
  db_recovery_file_dest: 'Default database recovery file destination',
  db_recovery_file_dest_size: 'Database recovery file dest size',
  remote_login_passwordfile: 'Password file usage parameter',
  instance_name: 'Instance name for Oracle instance',
  service_names: 'Service names this instance supports',
  nls_language: 'NLS language name',
  nls_territory: 'NLS territory name',
  nls_date_format: 'NLS default date format',
  nls_characterset: 'Database character set',
  optimizer_mode: 'Optimizer mode',
  cursor_sharing: 'Cursor sharing mode',
  recyclebin: 'Enable or disable the recyclebin',
  local_listener: 'Local listener address',
  dispatchers: 'Specifications of dispatchers',
  parallel_max_servers: 'Max number of parallel execution servers',
  parallel_min_servers: 'Min number of parallel execution servers',
  java_pool_size: 'Size of Java pool in bytes',
  large_pool_size: 'Size of large pool in bytes',
  db_files: 'Max allowable number of database files',
  resource_limit: 'Master switch for resource limit enforcement',
  sec_case_sensitive_logon: 'Case sensitive logon enabled',
};

export const BOOLEAN_PARAMETER = 1;
export const INTEGER_PARAMETER = 3;
export const LARGEST_INTEGER = 2147483647;
export const BIG_INTEGER_PARAMETER = 6;
export const PARAMETER_TYPE_NAMES: Readonly<Record<number, string>> = { 1: 'boolean', 2: 'string', 3: 'integer', 4: 'file', 6: 'big integer' };
export const PARAMETER_TYPE_NAME_LENGTH = Math.max(...Object.values(PARAMETER_TYPE_NAMES).map(typeName => typeName.length));
export const PARAMETER_NAME_LENGTH = 80;
export const PARAMETER_VALUE_LENGTH = 4000;

/** Oracle V$PARAMETER TYPE: 1=Boolean, 2=String, 3=Integer, 6=Big integer. */
const STRING_VALUED_PARAMETERS: ReadonlySet<string> = new Set(['nls_nchar_conv_excp']);

export function paramType(value: string, name?: string): number {
  const defined = name === undefined ? undefined : parameterDefinition(name);
  if (defined !== undefined) return defined.type;
  if (name !== undefined && STRING_VALUED_PARAMETERS.has(name)) return 2;
  if (value === 'TRUE' || value === 'FALSE') return 1;
  if (/^\d+$/.test(value)) return 3;
  if (/^\d+[MmGgKk]$/.test(value)) return 6;
  return 2;
}

import type { ResultSet } from '../../engine/executor/ResultSet';
import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber } from '../../engine/catalog/DataType';
import type { OracleInstance } from '../OracleInstance';
import { PARAMETER_DEFINITIONS, parameterDefinition } from '../parameterDefinitions';

export const NON_PARAMETER_SETTINGS: readonly string[] = ['nls_characterset', 'nls_nchar_characterset'];

export function effectiveParameterValues(instance: OracleInstance, sessionValues: ReadonlyMap<string, string> = new Map()): Map<string, string> {
  const stored = instance.getAllParameters();
  const values = new Map<string, string>();
  for (const definition of PARAMETER_DEFINITIONS) {
    values.set(definition.name, sessionValues.get(definition.name) ?? stored.get(definition.name) ?? definition.value ?? '');
  }
  return values;
}

export function effectiveParameterValue(instance: OracleInstance, session: unknown, name: string): string {
  const sessionValues = (session as { nls?: { typedOverrides(): Map<string, string> } } | undefined)?.nls?.typedOverrides();
  return sessionValues?.get(name) ?? instance.getParameter(name) ?? parameterDefinition(name)?.value ?? '';
}

export function buildVParameter(instance: OracleInstance, sessionValues: ReadonlyMap<string, string> = new Map(), systemScope = false): ResultSet {
  const values = effectiveParameterValues(instance, sessionValues);
  return queryResult(
    [
      { name: 'NUM', dataType: oracleNumber() },
      { name: 'NAME', dataType: oracleVarchar2(PARAMETER_NAME_LENGTH) },
      { name: 'TYPE', dataType: oracleNumber() },
      { name: 'VALUE', dataType: oracleVarchar2(PARAMETER_VALUE_LENGTH) },
      { name: 'DISPLAY_VALUE', dataType: oracleVarchar2(PARAMETER_VALUE_LENGTH) },
      { name: 'DEFAULT_VALUE', dataType: oracleVarchar2(255) },
      { name: 'ISDEFAULT', dataType: oracleVarchar2(9) },
      { name: 'ISSES_MODIFIABLE', dataType: oracleVarchar2(5) },
      { name: 'ISSYS_MODIFIABLE', dataType: oracleVarchar2(9) },
      { name: 'ISPDB_MODIFIABLE', dataType: oracleVarchar2(5) },
      { name: 'ISINSTANCE_MODIFIABLE', dataType: oracleVarchar2(5) },
      { name: 'ISMODIFIED', dataType: oracleVarchar2(10) },
      { name: 'ISADJUSTED', dataType: oracleVarchar2(5) },
      { name: 'ISDEPRECATED', dataType: oracleVarchar2(5) },
      { name: 'ISBASIC', dataType: oracleVarchar2(5) },
      { name: 'DESCRIPTION', dataType: oracleVarchar2(255) },
      { name: 'UPDATE_COMMENT', dataType: oracleVarchar2(255) },
      { name: 'HASH', dataType: oracleNumber() },
      { name: 'CON_ID', dataType: oracleNumber() },
    ],
    PARAMETER_DEFINITIONS.map((definition) => {
      const name = definition.name;
      const value = values.get(name) ?? '';
      const changed = instance.isParameterModified(name);
      const sessionChanged = sessionValues.has(name);
      const isModified = changed ? (systemScope ? 'MODIFIED' : 'SYSTEM_MOD') : sessionChanged ? 'MODIFIED' : 'FALSE';
      const overridden = changed || sessionChanged;
      const flag = (on: boolean): string => on ? 'TRUE' : 'FALSE';
      const reported = value === '' ? null : (definition.type === 6 ? parameterBytes(value) : value);
      return [
        definition.num, name, definition.type, reported,
        overridden || reported !== definition.value ? (reported === null ? null : parameterDisplay(name, reported)) : definition.displayValue, definition.defaultValue,
        flag(!instance.wasSpecifiedAtStartup(name)), flag(definition.sessionModifiable), definition.systemModifiable,
        flag(definition.pdbModifiable), flag(definition.instanceModifiable), isModified, 'FALSE',
        flag(definition.deprecated), flag(definition.basic), definition.description, instance.parameterUpdateComment(name), definition.hash, 0,
      ];
    })
  );
}

export function isSessionModifiable(name: string): boolean {
  return parameterDefinition(name)?.sessionModifiable ?? false;
}

const SIZE_UNITS: Readonly<Record<string, number>> = { K: 1024, M: 1024 ** 2, G: 1024 ** 3, T: 1024 ** 4 };

export function parameterBytes(value: string): string {
  const match = /^(\d+)([KMGT])$/i.exec(value);
  return match === null ? value : String(Number(match[1]) * SIZE_UNITS[match[2].toUpperCase()]);
}

export function bytesDisplay(value: string): string {
  if (!/^\d+$/.test(value) || value === '0') return value;
  const bytes = Number(value);
  for (const unit of ['T', 'G', 'M', 'K']) if (bytes % SIZE_UNITS[unit] === 0) return `${bytes / SIZE_UNITS[unit]}${unit}`;
  return value;
}

export function parameterDisplay(name: string, value: string): string {
  return parameterDefinition(name)?.type === BIG_INTEGER_PARAMETER ? bytesDisplay(value) : value;
}
