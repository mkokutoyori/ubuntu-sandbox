import type { EnvironmentLookup } from '../nls/ClientNls';
import { ORACLE_CONFIG, ORACLE_ERRORS } from '../OracleConfig';
import { ORACLE_HOME_PROGRAMS, ORACLE_PATCHING_PROGRAMS } from './homePrograms';

export const ORACLE_PROFILE_SCRIPT = '/etc/profile.d/oracle.sh';
export const ORACLE_HOME_BIN = `${ORACLE_CONFIG.HOME}/bin`;
export const OPATCH_DIRECTORY = `${ORACLE_CONFIG.HOME}/OPatch`;

export function oracleProgramPath(name: string): string | null {
  if (Object.prototype.hasOwnProperty.call(ORACLE_HOME_PROGRAMS, name)) return `${ORACLE_HOME_BIN}/${name}`;
  return Object.prototype.hasOwnProperty.call(ORACLE_PATCHING_PROGRAMS, name) ? `${OPATCH_DIRECTORY}/${name}` : null;
}

export function isOracleHomeProgram(name: string): boolean {
  return oracleProgramPath(name) !== null;
}

export interface MissingHomeReport {
  readonly output: string;
  readonly stderr?: string;
  readonly exitCode: number;
}

const HOME_REPORTS: ReadonlyMap<string, readonly string[]> = new Map([
  ['sqlplus', [ORACLE_ERRORS.SQLPLUS_MESSAGE_FILE_INITIALIZATION, ORACLE_ERRORS.SP2_0667, ORACLE_ERRORS.SP2_0750]],
  ['rman', ['', ORACLE_ERRORS.RMAN_MESSAGE_FILE_NOT_FOUND, '', ORACLE_ERRORS.RMAN_VERIFY_ORACLE_HOME]],
  ['expdp', [ORACLE_ERRORS.UDE_00013_WITHOUT_MESSAGE_FILE, ORACLE_ERRORS.UDE_00019, '']],
  ['impdp', [ORACLE_ERRORS.UDI_00013_WITHOUT_MESSAGE_FILE, ORACLE_ERRORS.UDI_00019, '']],
]);

export type LocalInstance =
  | { readonly kind: 'database' }
  | { readonly kind: 'refused'; readonly error: string }
  | { readonly kind: 'idle'; readonly sid: string };

const DATABASE: LocalInstance = { kind: 'database' };

const withoutTrailingSlashes = (path: string): string => path.replace(/\/+$/, '');

const SQLLDR_FATAL_STATUS = 3;
const printed = (lines: readonly string[]): MissingHomeReport => ({ output: `${lines.join('\n')}\n`, exitCode: 1 });

export function missingHomeReport(program: string, environment: EnvironmentLookup): MissingHomeReport | null {
  const home = environment('ORACLE_HOME') ?? '';
  if (program === 'adrci') return home === '' ? printed([ORACLE_ERRORS.ADRCI_ORACLE_HOME_NOT_SET]) : null;
  if (withoutTrailingSlashes(home) === ORACLE_CONFIG.HOME) return null;
  if (program === 'datapatch') return { output: '', stderr: `${OPATCH_DIRECTORY}/datapatch: line 23: ${home}/sqlpatch/sqlpatch: No such file or directory\n`, exitCode: 127 };
  if (program === 'sqlldr') return { output: '', stderr: ORACLE_ERRORS.SQLLDR_MESSAGE_FILE_NOT_FOUND.repeat(2), exitCode: SQLLDR_FATAL_STATUS };
  const lines = HOME_REPORTS.get(program);
  return lines === undefined ? null : printed(lines);
}

export function localInstanceNamedBy(environment: EnvironmentLookup | undefined): LocalInstance {
  const home = environment?.('ORACLE_HOME');
  if (environment === undefined || home === undefined) return DATABASE;
  const sid = environment('ORACLE_SID') ?? '';
  if (sid === '') return { kind: 'refused', error: ORACLE_ERRORS.ORA_12162 };
  if (home !== ORACLE_CONFIG.HOME) return { kind: 'refused', error: ORACLE_ERRORS.ORA_12547 };
  return sid === ORACLE_CONFIG.SID ? DATABASE : { kind: 'idle', sid };
}
