import type { CallArg } from '../plsql/PlsqlAst';
import { PackageArguments, type PackageCallSite } from '../plsql/PackageArguments';
import { PlsqlException } from '../plsql/PlsqlException';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import { packageFailure, withinPackage } from './packageFailure';

const SLEEP = /^(?:SYS\.)?(DBMS_SESSION|DBMS_LOCK)\.SLEEP$/;
const LONGEST_SLEEP_SECONDS = 3600;
const RAISED_AT: Readonly<Record<string, { readonly limit: number; readonly missing: number }>> = {
  DBMS_SESSION: { limit: 432, missing: 435 },
  DBMS_LOCK: { limit: 212, missing: 215 },
};

export function requestedSleep(name: string, given: readonly CallArg[], site: PackageCallSite): number | null {
  const owner = SLEEP.exec(name)?.[1];
  if (owner === undefined) return null;
  const args = new PackageArguments(['SECONDS'], given, site);
  if (given.length !== 1 || !args.has('SECONDS')) throw new PlsqlException('USER_DEFINED', 6550, oracleError(ORACLE_ERRORS.PLS_00306, 'SLEEP'));
  const seconds = args.number('SECONDS');
  const { limit, missing } = RAISED_AT[owner];
  if (seconds === null) throw packageFailure(oracleError(ORACLE_ERRORS.ORA_21560, '1'), withinPackage(owner, missing));
  if (Number.isNaN(seconds)) throw new PlsqlException('VALUE_ERROR', 6502, oracleError(ORACLE_ERRORS.ORA_06502, ': character to number conversion error'));
  if (seconds < 0 || seconds > LONGEST_SLEEP_SECONDS) throw packageFailure(ORACLE_ERRORS.ORA_38148, withinPackage('DBMS_SYS_ERROR', 79), withinPackage(owner, limit));
  return seconds;
}
