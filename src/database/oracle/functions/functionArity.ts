import { OracleError } from '../../engine/types/DatabaseError';
import { ORACLE_ERRORS } from '../OracleConfig';

type Arity = readonly [min: number, max: number];

const EXACT: Readonly<Record<string, number>> = {
  UPPER: 1, LOWER: 1, INITCAP: 1, LENGTH: 1, LENGTHB: 1, ASCII: 1, ABS: 1, CEIL: 1, FLOOR: 1, SQRT: 1, SIGN: 1, EXP: 1, LN: 1, SIN: 1, COS: 1, TAN: 1,
  SOUNDEX: 1, HEXTORAW: 1, CHARTOROWID: 1, ROWIDTOCHAR: 1, RAWTOHEX: 1, VSIZE: 1, LAST_DAY: 1, REVERSE: 1, TO_CLOB: 1,
  NVL: 2, NULLIF: 2, MOD: 2, REMAINDER: 2, POWER: 2, BITAND: 2, NANVL: 2, ADD_MONTHS: 2, MONTHS_BETWEEN: 2, NEXT_DAY: 2, LOG: 2,
  NVL2: 3, WIDTH_BUCKET: 4,
};

const AT_LEAST_OR_909: Readonly<Record<string, number>> = { CONCAT: 2 };

const RANGE: Readonly<Record<string, Arity>> = {
  SUBSTR: [2, 3], SUBSTRB: [2, 3], LPAD: [2, 3], RPAD: [2, 3], REPLACE: [2, 3], INSTR: [2, 4], INSTRB: [2, 4], LTRIM: [1, 2], RTRIM: [1, 2],
  ROUND: [1, 2], TRUNC: [1, 2], TO_CHAR: [1, 3], TO_NUMBER: [1, 3], TO_BINARY_DOUBLE: [1, 3], TO_BINARY_FLOAT: [1, 3], TO_NCHAR: [1, 3], TO_DATE: [1, 3], DUMP: [1, 4], NLSSORT: [1, 2],
  COALESCE: [2, Infinity], GREATEST: [1, Infinity], LEAST: [1, Infinity], DECODE: [3, Infinity],
};

export function checkFunctionArity(name: string, count: number): void {
  const exact = EXACT[name];
  if (exact !== undefined) {
    if (count !== exact) throw new OracleError(909, ORACLE_ERRORS.ORA_00909.replace(/^ORA-\d+: /, ''));
    return;
  }
  const floor = AT_LEAST_OR_909[name];
  if (floor !== undefined && count < floor) throw new OracleError(909, ORACLE_ERRORS.ORA_00909.replace(/^ORA-\d+: /, ''));
  const range = RANGE[name];
  if (range === undefined) return;
  if (count < range[0]) throw new OracleError(938, ORACLE_ERRORS.ORA_00938.replace(/^ORA-\d+: /, ''));
  if (count > range[1]) throw new OracleError(939, ORACLE_ERRORS.ORA_00939.replace(/^ORA-\d+: /, ''));
}

export function firstExtraArgument(name: string, count: number): number | undefined {
  const range = RANGE[name];
  return range !== undefined && count > range[1] ? range[1] : undefined;
}
