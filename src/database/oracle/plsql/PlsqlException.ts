/**
 * PL/SQL exception hierarchy — concrete classes for every predefined
 * exception in the STANDARD package, plus the user-defined family.
 *
 * Real Oracle ships ~25 named exceptions in `STANDARD` (NO_DATA_FOUND,
 * TOO_MANY_ROWS, ZERO_DIVIDE, INVALID_NUMBER, …) plus the
 * RAISE_APPLICATION_ERROR family at codes 20000-20999. We model both
 * here so the interpreter can match on either name or code with a
 * single registry.
 */

import { ORACLE_ERRORS, oracleErrorCode } from '../OracleConfig';

const BACKTRACE_LINE = /^ORA-06512: /;

export const backtraceLine = (unit: string | null, line: number): string =>
  (unit === null ? `ORA-06512: at line ${line}` : `ORA-06512: at "${unit}", line ${line}`);

export const isBacktraceLine = (entry: string): boolean => BACKTRACE_LINE.test(entry);

const FETCHED_NULL = oracleErrorCode(ORACLE_ERRORS.ORA_01405);
const CLIENT_ERROR_TEXT_LIMIT = 2045;

export class PlsqlException extends Error {
  /** Oracle-style ORA-/SP2- error code. */
  readonly errorCode: number;
  /** Canonical name in the STANDARD package (NO_DATA_FOUND, …). */
  readonly exceptionName: string;
  /** True for user-defined errors raised via RAISE_APPLICATION_ERROR. */
  readonly userDefined: boolean;
  /** Source line of the innermost statement that raised it (ORA-06512 frame). */
  line?: number;
  culprit?: string;
  offset?: number;
  callPosition?: number;
  ignoredStatementKind?: string;
  origin: string[] = [];
  cause: string[] = [];
  rethrows?: PlsqlException;
  replacesStack = false;
  trailer: readonly string[] = [];
  fromSql = false;
  sqlFrames: readonly string[] = [];
  private leftCursorLoop = false;

  unwound(at: (line: number) => string): string[] {
    return [...this.origin, at(this.line ?? 1), ...this.cause];
  }

  leaveCursorLoop(at: (line: number) => string): void {
    if (this.leftCursorLoop) return;
    this.leftCursorLoop = true;
    this.origin = [...this.origin, at(this.line ?? 1)];
  }

  leaveUnit(at: (line: number) => string): void {
    this.origin = this.unwound(at);
    this.cause = [];
    this.leftCursorLoop = false;
    this.line = undefined;
  }

  framesText(): string {
    return this.origin.map(entry => `\n${entry}`).join('');
  }

  anonymousText(): string {
    if (this.errorCode === FETCHED_NULL) return this.message;
    return [this.message, ...this.unwound(line => backtraceLine(null, line)), ...this.trailer].join('\n').slice(0, CLIENT_ERROR_TEXT_LIMIT);
  }

  constructor(name: string, code: number, message: string, userDefined: boolean = false) {
    super(message);
    this.exceptionName = name.toUpperCase();
    this.errorCode = code;
    this.userDefined = userDefined;
    this.name = 'PlsqlException';
  }
}

/** Definition of one predefined exception. */
export interface PredefinedException {
  readonly name: string;
  readonly errorCode: number;
  readonly defaultMessage: string;
}

/** Oracle 19c STANDARD-package predefined exceptions (subset, the most
 *  commonly used). */
export const PREDEFINED_EXCEPTIONS: ReadonlyArray<PredefinedException> = [
  { name: 'ACCESS_INTO_NULL',         errorCode: 6530, defaultMessage: 'ORA-06530: Reference to uninitialized composite' },
  { name: 'CASE_NOT_FOUND',           errorCode: 6592, defaultMessage: 'ORA-06592: CASE not found while executing CASE statement' },
  { name: 'COLLECTION_IS_NULL',       errorCode: 6531, defaultMessage: 'ORA-06531: Reference to uninitialized collection' },
  { name: 'CURSOR_ALREADY_OPEN',      errorCode: 6511, defaultMessage: ORACLE_ERRORS.ORA_06511 },
  { name: 'DUP_VAL_ON_INDEX',         errorCode: 1,    defaultMessage: 'ORA-00001: unique constraint violated' },
  { name: 'INVALID_CURSOR',           errorCode: 1001, defaultMessage: 'ORA-01001: invalid cursor' },
  { name: 'INVALID_NUMBER',           errorCode: 1722, defaultMessage: 'ORA-01722: invalid number' },
  { name: 'LOGIN_DENIED',             errorCode: 1017, defaultMessage: 'ORA-01017: invalid username/password' },
  { name: 'NO_DATA_FOUND',            errorCode: 1403, defaultMessage: 'ORA-01403: no data found' },
  { name: 'NOT_LOGGED_ON',            errorCode: 1012, defaultMessage: 'ORA-01012: not logged on' },
  { name: 'PROGRAM_ERROR',            errorCode: 6501, defaultMessage: 'ORA-06501: PL/SQL: program error' },
  { name: 'ROWTYPE_MISMATCH',         errorCode: 6504, defaultMessage: 'ORA-06504: PL/SQL: Return types of result set variables do not match' },
  { name: 'SELF_IS_NULL',             errorCode: 30625, defaultMessage: 'ORA-30625: method dispatch on NULL SELF argument is disallowed' },
  { name: 'STORAGE_ERROR',            errorCode: 6500, defaultMessage: 'ORA-06500: PL/SQL: storage error' },
  { name: 'SUBSCRIPT_BEYOND_COUNT',   errorCode: 6533, defaultMessage: 'ORA-06533: Subscript beyond count' },
  { name: 'SUBSCRIPT_OUTSIDE_LIMIT',  errorCode: 6532, defaultMessage: 'ORA-06532: Subscript outside of limit' },
  { name: 'SYS_INVALID_ROWID',        errorCode: 1410, defaultMessage: 'ORA-01410: invalid ROWID' },
  { name: 'TIMEOUT_ON_RESOURCE',      errorCode: 51,   defaultMessage: 'ORA-00051: timeout occurred while waiting for a resource' },
  { name: 'TOO_MANY_ROWS',            errorCode: 1422, defaultMessage: 'ORA-01422: exact fetch returns more than requested number of rows' },
  { name: 'VALUE_ERROR',              errorCode: 6502, defaultMessage: 'ORA-06502: PL/SQL: numeric or value error' },
  { name: 'ZERO_DIVIDE',              errorCode: 1476, defaultMessage: 'ORA-01476: divisor is equal to zero' },
];

const UTL_FILE_EXCEPTIONS: ReadonlyArray<PredefinedException> = [
  ['INVALID_PATH', ORACLE_ERRORS.ORA_29280],
  ['INVALID_MODE', ORACLE_ERRORS.ORA_29281],
  ['INVALID_FILEHANDLE', ORACLE_ERRORS.ORA_29282],
  ['INVALID_OPERATION', ORACLE_ERRORS.ORA_29283_BARE],
  ['READ_ERROR', ORACLE_ERRORS.ORA_29284],
  ['WRITE_ERROR', ORACLE_ERRORS.ORA_29285],
  ['INTERNAL_ERROR', ORACLE_ERRORS.ORA_29286],
  ['INVALID_MAXLINESIZE', ORACLE_ERRORS.ORA_29287],
  ['INVALID_FILENAME', ORACLE_ERRORS.ORA_29288],
  ['ACCESS_DENIED', ORACLE_ERRORS.ORA_29289],
  ['INVALID_OFFSET', ORACLE_ERRORS.ORA_29290],
  ['DELETE_FAILED', ORACLE_ERRORS.ORA_29291],
  ['RENAME_FAILED', ORACLE_ERRORS.ORA_29292],
  ['CHARSETMISMATCH', ORACLE_ERRORS.ORA_29298],
].map(([name, defaultMessage]) => ({ name: `UTL_FILE.${name}`, errorCode: oracleErrorCode(defaultMessage), defaultMessage }));

const NETWORK_PACKAGE_EXCEPTIONS: ReadonlyArray<PredefinedException> = [
  ['UTL_HTTP.REQUEST_FAILED', ORACLE_ERRORS.ORA_29273],
  ['UTL_HTTP.END_OF_BODY', ORACLE_ERRORS.ORA_29266],
  ['UTL_HTTP.BAD_ARGUMENT', ORACLE_ERRORS.ORA_29261],
  ['UTL_HTTP.BAD_URL', ORACLE_ERRORS.ORA_29262],
  ['UTL_HTTP.UNKNOWN_SCHEME', ORACLE_ERRORS.ORA_29264],
  ['UTL_HTTP.TOO_MANY_REQUESTS', ORACLE_ERRORS.ORA_29270],
  ['UTL_HTTP.TRANSFER_TIMEOUT', ORACLE_ERRORS.ORA_29276],
  ['UTL_HTTP.NETWORK_ACCESS_DENIED', ORACLE_ERRORS.ORA_24247],
  ['UTL_INADDR.UNKNOWN_HOST', ORACLE_ERRORS.ORA_29257],
  ['UTL_INADDR.NETWORK_ACCESS_DENIED', ORACLE_ERRORS.ORA_24247],
].map(([name, defaultMessage]) => ({ name, errorCode: oracleErrorCode(defaultMessage), defaultMessage }));

const DBMS_SQL_EXCEPTIONS: ReadonlyArray<PredefinedException> = [
  { name: 'DBMS_SQL.INCONSISTENT_TYPE', errorCode: oracleErrorCode(ORACLE_ERRORS.ORA_06562), defaultMessage: ORACLE_ERRORS.ORA_06562 },
];

/** Look up a predefined exception by name. */
export function findPredefinedException(name: string): PredefinedException | undefined {
  const wanted = name.toUpperCase().replace(/^SYS\./, '').replace(/^STANDARD\./, '');
  return [...PREDEFINED_EXCEPTIONS, ...UTL_FILE_EXCEPTIONS, ...NETWORK_PACKAGE_EXCEPTIONS, ...DBMS_SQL_EXCEPTIONS].find(e => e.name === wanted);
}

/** Match a runtime error message to a predefined exception name. */
export function matchPredefinedException(message: string): PredefinedException | undefined {
  for (const e of PREDEFINED_EXCEPTIONS) {
    if (message.includes(e.defaultMessage)) return e;
    if (message.includes(`ORA-${e.errorCode.toString().padStart(5, '0')}`)) return e;
  }
  return undefined;
}
