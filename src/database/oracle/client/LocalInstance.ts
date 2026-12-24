import type { EnvironmentLookup } from '../nls/ClientNls';
import { ORACLE_CONFIG, ORACLE_ERRORS } from '../OracleConfig';

export const ORACLE_PROFILE_SCRIPT = '/etc/profile.d/oracle.sh';
export const ORACLE_HOME_BIN = `${ORACLE_CONFIG.HOME}/bin`;

export const ORACLE_HOME_PROGRAMS: Readonly<Record<string, number>> = {
  sqlplus: 0o755,
  rman: 0o751,
  lsnrctl: 0o751,
  tnsping: 0o751,
  expdp: 0o751,
  impdp: 0o751,
  sqlldr: 0o751,
  orapwd: 0o751,
  adrci: 0o751,
  dgmgrl: 0o751,
  dbca: 0o750,
  oerr: 0o755,
  dbv: 0o751,
};

export function isOracleHomeProgram(name: string): boolean {
  return Object.prototype.hasOwnProperty.call(ORACLE_HOME_PROGRAMS, name);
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

export function missingHomeReport(program: string, environment: EnvironmentLookup): readonly string[] | null {
  const home = environment('ORACLE_HOME') ?? '';
  if (program === 'adrci') return home === '' ? [ORACLE_ERRORS.ADRCI_ORACLE_HOME_NOT_SET] : null;
  return withoutTrailingSlashes(home) === ORACLE_CONFIG.HOME ? null : HOME_REPORTS.get(program) ?? null;
}

export function localInstanceNamedBy(environment: EnvironmentLookup | undefined): LocalInstance {
  const home = environment?.('ORACLE_HOME');
  if (environment === undefined || home === undefined) return DATABASE;
  const sid = environment('ORACLE_SID') ?? '';
  if (sid === '') return { kind: 'refused', error: ORACLE_ERRORS.ORA_12162 };
  if (home !== ORACLE_CONFIG.HOME) return { kind: 'refused', error: ORACLE_ERRORS.ORA_12547 };
  return sid === ORACLE_CONFIG.SID ? DATABASE : { kind: 'idle', sid };
}
