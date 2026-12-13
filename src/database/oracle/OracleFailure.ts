import { OracleError } from '../engine/types/DatabaseError';
import { ORACLE_ERRORS, oracleError, oracleErrorCode } from './OracleConfig';

export function oracleFailure(template: string, ...values: readonly string[]): OracleError {
  const message = oracleError(template, ...values);
  return new OracleError(oracleErrorCode(message), message.replace(/^ORA-\d+: /, ''));
}

export function missingRelation(): OracleError {
  return oracleFailure(ORACLE_ERRORS.ORA_00942);
}

export function invalidNumber(): OracleError {
  return oracleFailure(ORACLE_ERRORS.ORA_01722);
}
