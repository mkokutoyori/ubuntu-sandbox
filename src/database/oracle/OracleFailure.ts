import { OracleError } from '../engine/types/DatabaseError';
import { ORACLE_ERRORS, oracleError, oracleErrorCode } from './OracleConfig';

export function oracleFailure(template: string, ...values: readonly string[]): OracleError {
  const message = oracleError(template, ...values);
  return new OracleError(oracleErrorCode(message), message.replace(/^ORA-\d+: /, ''));
}

const DICTIONARY_VIEW_NAME = /^(?:DBA_|CDB_|G?V\$)/;

export function missingRelation(schema: string, name: string): OracleError {
  const upper = name.toUpperCase();
  const dictionary = DICTIONARY_VIEW_NAME.test(upper);
  return new OracleError(942, `table or view "${dictionary ? 'SYS' : schema.toUpperCase()}"."${dictionary ? upper.replace('$', '_$') : upper}" does not exist`);
}

export function invalidNumber(text: string, column?: string): OracleError {
  let i = 0;
  while (text[i] === ' ') i++;
  if (text[i] === '+' || text[i] === '-') i++;
  while (/[\d.]/.test(text[i] ?? '')) i++;
  if (text[i] === 'e' || text[i] === 'E') {
    i++;
    if (text[i] === '+' || text[i] === '-') i++;
    while (/\d/.test(text[i] ?? '')) i++;
  }
  while (text[i] === ' ') i++;
  const offending = i < text.length ? text[i] : text[Math.max(0, text.length - 1)];
  const message = oracleError(ORACLE_ERRORS.ORA_03302, text);
  return new OracleError(1722, `unable to convert string value containing '${offending}' to a number:${column === undefined ? '' : ` ${column}`}\n${message}`);
}
