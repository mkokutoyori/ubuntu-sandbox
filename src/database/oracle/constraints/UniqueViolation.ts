import { OracleError } from '../../engine/types/DatabaseError';
import { ORACLE_ERRORS, oracleError, oracleErrorCode } from '../OracleConfig';

export function uniqueViolation(schema: string, constraint: string): OracleError {
  const message = oracleError(ORACLE_ERRORS.ORA_00001, `${schema}.${constraint}`);
  return new OracleError(oracleErrorCode(message), message.replace(/^ORA-\d+: /, ''));
}
