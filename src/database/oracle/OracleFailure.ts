import { OracleError } from '../engine/types/DatabaseError';
import { ORACLE_ERRORS, missingFileOsLines, oracleError, oracleErrorCode } from './OracleConfig';

export function oracleFailure(template: string, ...values: readonly string[]): OracleError {
  const message = oracleError(template, ...values);
  return new OracleError(oracleErrorCode(message), message.replace(/^ORA-\d+: /, ''));
}

export function oracleFailureAt(offset: number | undefined, template: string, ...values: readonly string[]): OracleError {
  const message = oracleError(template, ...values);
  return new OracleError(oracleErrorCode(message), message.replace(/^ORA-\d+: /, ''), offset);
}

export function datafileFailure(template: string, file: { readonly fileNo: number; readonly path: string }, offset?: number): OracleError {
  const message = oracleError(template, String(file.fileNo));
  return new OracleError(oracleErrorCode(message), `${message.replace(/^ORA-\d+: /, '')}\n${oracleError(ORACLE_ERRORS.ORA_01110, String(file.fileNo), file.path)}`, offset);
}

export function corruptBlockLines(file: { readonly fileNo: number; readonly path: string }, block: number): string[] {
  return [oracleError(ORACLE_ERRORS.ORA_01578, String(file.fileNo), String(block)), oracleError(ORACLE_ERRORS.ORA_01110, String(file.fileNo), file.path)];
}

export function corruptBlockFailure(file: { readonly fileNo: number; readonly path: string }, block: number): OracleError {
  const message = corruptBlockLines(file, block).join('\n');
  return new OracleError(oracleErrorCode(message), message.replace(/^ORA-\d+: /, ''));
}

export function lostDatafileLines(file: { readonly fileNo: number; readonly path: string }): string[] {
  return [
    oracleError(ORACLE_ERRORS.ORA_01116, String(file.fileNo)), oracleError(ORACLE_ERRORS.ORA_01110, String(file.fileNo), file.path),
    ORACLE_ERRORS.ORA_27041, ...missingFileOsLines(3),
  ];
}

export function lostDatafileFailure(file: { readonly fileNo: number; readonly path: string }): OracleError {
  const message = lostDatafileLines(file).join('\n');
  return new OracleError(oracleErrorCode(message), message.replace(/^ORA-\d+: /, ''));
}

export function missingRelation(): OracleError {
  return oracleFailure(ORACLE_ERRORS.ORA_00942);
}

export function invalidNumber(): OracleError {
  return oracleFailure(ORACLE_ERRORS.ORA_01722);
}
