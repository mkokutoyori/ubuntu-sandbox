import { OracleError } from '../engine/types/DatabaseError';
import { oracleError, oracleErrorCode } from './OracleConfig';

export function oracleFailure(template: string, ...values: readonly string[]): OracleError {
  const message = oracleError(template, ...values);
  return new OracleError(oracleErrorCode(message), message.replace(/^ORA-\d+: /, ''));
}

export function missingRelation(schema: string, name: string): OracleError {
  return new OracleError(942, `table or view "${schema.toUpperCase()}"."${name.toUpperCase()}" does not exist`);
}
