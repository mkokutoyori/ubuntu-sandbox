/*
 * Probe - how TO_DATE and TO_TIMESTAMP read a text through a format model, measured on Oracle Database Free 23.26.4 (container `ofree`,
 * NLS_LANG unset, captures taken on 2026-12-06, so an element left out of the format defaults to December 2026, day 1).
 * Before this change two readers coexisted: dateSupport.parseDateWithPattern split the text and the format on punctuation and compared
 * the pieces to a dozen element names, and a second date model (merged from the other branch) carried its own tokenizer beside the one
 * TO_CHAR uses. Both tokenizers now are one (dateFormatModel.tokenizeDateFormat) and the reader works on its tokens.
 * What the captures show and the reader now does: punctuation in the format matches any single punctuation of the text, or nothing
 * before a digit, but never a letter (ORA-01861); spaces around fields are free unless FX is on; a numeric field reads up to its width,
 * a sign counting in it; YY and RR at the end of a field read four digits as a full year; MON and MONTH accept both the name and the
 * abbreviation, DAY and DY do not; TH and SP are ignored on input; a text that ends before a date element is ORA-01840, before a time
 * element it is complete; elements given twice (ORA-01810), Q/W/WW/IW/CC/IYYY/YEAR (ORA-01820), D with DAY (ORA-01817), HH24 with a
 * meridian (ORA-01818) are refused from the format alone, under the format argument; values that disagree with a Julian day, a day of
 * the year or a seconds-of-day are refused (ORA-01831, 01833 to 01838); letters where a year is expected give ORA-01841, elsewhere
 * ORA-01858. FF, X and the zone elements are refused in TO_DATE (ORA-01821); TO_TIMESTAMP accepts FF and X and refuses the zone, with
 * its marker under the text.
 * The 23ai client rewords ORA-01830, ORA-01843 and ORA-01858 ("Date format picture ends before converting entire input string.", "An
 * invalid month was specified.", "A non-numeric character was found instead of a numeric character."); the simulator announces 19c and
 * prints the 19c text of its catalogue, so those three are matched on that text.
 * Discriminated against both parents of the merge (the probe and the new catalogue entries copied into a worktree of each): on
 * 2fdb05ede (this branch, split reader) 160 of the 180 cases fall, on 2d0a9a71e (the other branch, its own model) 104 fall. Pass on
 * both, 9: the WITNESS of an ISO text read with its own format; three texts whose separators both readers skipped (2024/03/05,
 * 2024 3 5, 2024.03.05); 5/3/24 read with DD/MM/YYYY, a meridian with no hour, a matching DY before the date, an FX text that matches
 * exactly, all read the same way by both; and an empty text, which is NULL before any reader.
 * Not in the probe: a negative year (SYYYY '-5', 'YYYY BC') reads as Oracle reads it but cannot be stored, the wall text of a DATE
 * having four unsigned digits (TODO.md [oracle-bc-dates]).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { OracleDatabase } from '@/database/oracle/OracleDatabase';
import { ORACLE_ERRORS } from '@/database/oracle/OracleConfig';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SimulationClock, installSimulationClock, __resetSimulationClock } from '@/events/SimulationClock';

const CAPTURE_DAY_MS = Date.UTC(2026, 11, 6, 12, 0, 0);

let db: OracleDatabase;
let executor: ReturnType<OracleDatabase['connectAsSysdba']>['executor'];

beforeEach(() => {
  installSimulationClock(new SimulationClock({ startPump: () => () => undefined, originMs: CAPTURE_DAY_MS }));
  resetAllOracleInstances();
  db = new OracleDatabase();
  db.instance.startup();
  executor = db.connectAsSysdba().executor;
});

afterEach(() => {
  __resetSimulationClock();
});

const quoted = (text: string): string => `'${text.replace(/'/g, "''")}'`;

function toDate(format: string, text: string): unknown {
  const sql = `SELECT TO_CHAR(TO_DATE(${quoted(text)}, ${quoted(format)}), 'YYYY-MM-DD HH24:MI:SS') FROM dual`;
  return db.executeSql(executor, sql).rows[0][0];
}

function toTimestamp(format: string, text: string): unknown {
  const sql = `SELECT TO_CHAR(TO_TIMESTAMP(${quoted(text)}, ${quoted(format)}), 'YYYY-MM-DD HH24:MI:SS.FF') FROM dual`;
  return db.executeSql(executor, sql).rows[0][0];
}

function sqlplus(line: string): string[] {
  const shell = SqlPlusSubShell.create(new LinuxServer('linux-server', 'db', 100, 100), ['/', 'as', 'sysdba']).subShell;
  return shell.processLine(line).output.map((printed) => printed.trimEnd());
}

const READ: readonly (readonly [string, string, string])[] = [
  ['YYYY-MM-DD HH24:MI:SS', '2024-03-05 13:04:05', '2024-03-05 13:04:05'],
  ['YYYY "at" MM', '2024 at 03', '2024-03-01 00:00:00'],
  ['YYYY "at" MM', '2024 AT 03', '2024-03-01 00:00:00'],
  ['YYYY|MM', '2024 05', '2024-05-01 00:00:00'],
  ['DL', 'Tuesday, March 05, 2024', '2024-03-05 00:00:00'],
  ['D', '3', '2026-12-01 00:00:00'],
  ['DAY', 'TUESDAY', '2026-12-01 00:00:00'],
  ['DY', 'TUE', '2026-12-01 00:00:00'],
  ['DDD', '065', '2026-03-06 00:00:00'],
  ['J', '2460375', '2024-03-05 00:00:00'],
  ['SSSSS', '3600', '2026-12-01 01:00:00'],
  ['Y,YYY', '2,024', '2024-12-01 00:00:00'],
  ['Y,YYY', '2024', '2024-12-01 00:00:00'],
  ['RM', 'III', '2026-03-01 00:00:00'],
  ['RM', 'viii', '2026-08-01 00:00:00'],
  ['BC', 'AD', '2026-12-01 00:00:00'],
  ['AD', 'AD', '2026-12-01 00:00:00'],
  ['YYYY MM DD', '2024-03-05', '2024-03-05 00:00:00'],
  ['YYYY-MM-DD', '2024/03/05', '2024-03-05 00:00:00'],
  ['YYYY-MM-DD', '2024 3 5', '2024-03-05 00:00:00'],
  ['YYYY.MM.DD', '2024.03.05', '2024-03-05 00:00:00'],
  ['YYYYMMDD', '2024035', '2024-03-05 00:00:00'],
  ['YYYYDDD', '2024065', '2024-03-05 00:00:00'],
  ['DD-MON-YYYY', '05-march-2024', '2024-03-05 00:00:00'],
  ['DD-MONTH-YYYY', '05-MAR-2024', '2024-03-05 00:00:00'],
  ['MONTH DD', 'march   05', '2026-03-05 00:00:00'],
  ['YY', '5', '2005-12-01 00:00:00'],
  ['YY', '99', '2099-12-01 00:00:00'],
  ['RR', '5', '2005-12-01 00:00:00'],
  ['RR', '99', '1999-12-01 00:00:00'],
  ['RR', '2024', '2024-12-01 00:00:00'],
  ['RRRR', '24', '2024-12-01 00:00:00'],
  ['DD-MON-RR', '05-MAR-2024', '2024-03-05 00:00:00'],
  ['DD-MON-YY', '05-MAR-2024', '2024-03-05 00:00:00'],
  ['DD-MON-RR', '05-MAR-1950', '1950-03-05 00:00:00'],
  ['DD/MM/YYYY', '5/3/24', '0024-03-05 00:00:00'],
  ['YYYY-MM-DD HH24', '2024-03-05', '2024-03-05 00:00:00'],
  ['YYYY-MM-DD HH24:MI', '2024-03-05 13', '2024-03-05 13:00:00'],
  ['YYYY-MM', '2024 - 03', '2024-03-01 00:00:00'],
  ['YYYY-MM', '202403', '2024-03-01 00:00:00'],
  ['YYYY MM', '2024-03', '2024-03-01 00:00:00'],
  ['YYYY MM', '2024 -3', '2024-03-01 00:00:00'],
  ['YYYY MM', '2024 +3', '2024-03-01 00:00:00'],
  ['YYYY-MM-DD', '  2024 - 03 - 05  ', '2024-03-05 00:00:00'],
  ['YYYY', '   2024', '2024-12-01 00:00:00'],
  ['YYYY', '2024   ', '2024-12-01 00:00:00'],
  ['YYYY"y"', '2024', '2024-12-01 00:00:00'],
  ['YYYY-MM-DD"T"HH24', '2024-03-05t13', '2024-03-05 13:00:00'],
  ['DD-MON', '05-MAR', '2026-03-05 00:00:00'],
  ['MM/DD', '3/5', '2026-03-05 00:00:00'],
  ['DDTH-MM', '05-03', '2026-03-05 00:00:00'],
  ['DD.MM.YYYY HH24MISS', '05.03.2024 130405', '2024-03-05 13:04:05'],
  ['HH', '10', '2026-12-01 10:00:00'],
  ['HH:MI', '10:30', '2026-12-01 10:30:00'],
  ['HH AM', '10 PM', '2026-12-01 22:00:00'],
  ['HH12 A.M.', '10 P.M.', '2026-12-01 22:00:00'],
  ['HH AM', '12 AM', '2026-12-01 00:00:00'],
  ['HH AM', '12 PM', '2026-12-01 12:00:00'],
  ['YYYY HH:MI:SS AM', '2024 12:00:00 AM', '2024-12-01 00:00:00'],
  ['YYYY-MM-DD AM', '2024-03-05 PM', '2024-03-05 00:00:00'],
  ['HH24 MI SSSSS', '01 00 3600', '2026-12-01 01:00:00'],
  ['HH AM SSSSS', '01 AM 3600', '2026-12-01 01:00:00'],
  ['J DD', '2460375 05', '2024-03-05 00:00:00'],
  ['J D', '2460375 3', '2024-03-05 00:00:00'],
  ['YYYY DDD MM', '2024 065 03', '2024-03-05 00:00:00'],
  ['DY YYYY-MM-DD', 'TUE 2024-03-05', '2024-03-05 00:00:00'],
  ['fxYYYY-MM-DD', '2024-03-05', '2024-03-05 00:00:00'],
  ['fxYYYY-fxMM-DD', '2024-3-5', '2024-03-05 00:00:00'],
  ['fmYYYY-MM-DD', '2024-3-5', '2024-03-05 00:00:00'],
];

const REFUSED: readonly (readonly [string, string, string])[] = [
  ['YYYY-MM-DD HH24:MI:SS.FF', '2024-03-05 13:04:05.12', ORACLE_ERRORS.ORA_01821],
  ['YYYY-MM-DD HH24:MI:SSXFF', '2024-03-05 13:04:05.12', ORACLE_ERRORS.ORA_01821],
  ['YYYY-MM-DD TZH', '2024-03-05 +02', ORACLE_ERRORS.ORA_01821],
  ['SS.FF', '05.123', ORACLE_ERRORS.ORA_01821],
  ['QQ', '2024-03-05', ORACLE_ERRORS.ORA_01820],
  ['Q', '1', ORACLE_ERRORS.ORA_01820],
  ['W', '1', ORACLE_ERRORS.ORA_01820],
  ['WW', '10', ORACLE_ERRORS.ORA_01820],
  ['IW', '10', ORACLE_ERRORS.ORA_01820],
  ['CC', '21', ORACLE_ERRORS.ORA_01820],
  ['SCC', '21', ORACLE_ERRORS.ORA_01820],
  ['IYYY', '2024', ORACLE_ERRORS.ORA_01820],
  ['IY', '24', ORACLE_ERRORS.ORA_01820],
  ['I', '4', ORACLE_ERRORS.ORA_01820],
  ['YEAR', 'TWENTY TWENTY-FOUR', ORACLE_ERRORS.ORA_01820],
  ['D D', '3 3', ORACLE_ERRORS.ORA_01810],
  ['YYYY YYYY', '2024 2024', ORACLE_ERRORS.ORA_01810],
  ['MM MM', '03 03', ORACLE_ERRORS.ORA_01810],
  ['D DAY', '3 MONDAY', ORACLE_ERRORS.ORA_01817],
  ['HH24 AM', '13 PM', ORACLE_ERRORS.ORA_01818],
  ['DDTH', '05TH', ORACLE_ERRORS.ORA_01830],
  ['DDSP', 'FIVE', ORACLE_ERRORS.ORA_01858],
  ['DDSPTH', 'FIFTH', ORACLE_ERRORS.ORA_01858],
  ['HH', '13', ORACLE_ERRORS.ORA_01849],
  ['HH12', '00', ORACLE_ERRORS.ORA_01849],
  ['HH24', '24', ORACLE_ERRORS.ORA_01850],
  ['MI', '60', ORACLE_ERRORS.ORA_01851],
  ['SS', '60', ORACLE_ERRORS.ORA_01852],
  ['DD', '32', ORACLE_ERRORS.ORA_01847],
  ['DD-MM', '31-02', ORACLE_ERRORS.ORA_01839],
  ['YYYY-MM-DD', '2024-02-30', ORACLE_ERRORS.ORA_01839],
  ['YYYY', '0', ORACLE_ERRORS.ORA_01841],
  ['YYYY', '-5', ORACLE_ERRORS.ORA_01841],
  ['YYYY', '12345', ORACLE_ERRORS.ORA_01830],
  ['YYYY', '2024-', ORACLE_ERRORS.ORA_01830],
  ['DD-MM-YYY', '05-03-2024', ORACLE_ERRORS.ORA_01830],
  ['YYYY-MM-DD', '2024-03-05 junk', ORACLE_ERRORS.ORA_01830],
  ['YYYY-MM-DD', '2024-3-5x', ORACLE_ERRORS.ORA_01830],
  ['YYYY-MM-DD', '2024-03-05-', ORACLE_ERRORS.ORA_01830],
  ['YYYY-MM-DD', '2024-03-05.', ORACLE_ERRORS.ORA_01830],
  ['MONTH', 'Marchx', ORACLE_ERRORS.ORA_01830],
  ['MON', 'Sept', ORACLE_ERRORS.ORA_01830],
  ['RM', 'XIII', ORACLE_ERRORS.ORA_01830],
  ['DY', 'TUESDAY', ORACLE_ERRORS.ORA_01830],
  ['DD-MON-RR', '2024-03-05', ORACLE_ERRORS.ORA_01861],
  ['YYYY-MM', '2024x03', ORACLE_ERRORS.ORA_01861],
  ['YYYY-MM', '2024a03', ORACLE_ERRORS.ORA_01861],
  ['YYYY MM', '2024abc03', ORACLE_ERRORS.ORA_01861],
  ['"x"YYYY', 'y2024', ORACLE_ERRORS.ORA_01861],
  ['fxYYYY-MM-DD', '2024/03/05', ORACLE_ERRORS.ORA_01861],
  ['fxYYYY-MM-DD', '2024-3-5', ORACLE_ERRORS.ORA_01862],
  ['fxYYYY-MM-DD HH24', '2024-03-05', ORACLE_ERRORS.ORA_01840],
  ['fxYYYY-MM-DD', '2024-03-05  ', ORACLE_ERRORS.ORA_01830],
  ['YYYY-MM-DD', '2024-03-', ORACLE_ERRORS.ORA_01840],
  ['YYYY-MM-DD', '2024', ORACLE_ERRORS.ORA_01840],
  ['YYYY-MM-DD', '2024-xx-05', ORACLE_ERRORS.ORA_01858],
  ['YYYY-MM', '2024--03', ORACLE_ERRORS.ORA_01843],
  ['MM', '00', ORACLE_ERRORS.ORA_01843],
  ['MON', 'XYZ', ORACLE_ERRORS.ORA_01843],
  ['DY', 'XYZ', ORACLE_ERRORS.ORA_01846],
  ['DAY', 'TUE', ORACLE_ERRORS.ORA_01846],
  ['D', '8', ORACLE_ERRORS.ORA_01846],
  ['D', '0', ORACLE_ERRORS.ORA_01846],
  ['HH AM', '10 XM', ORACLE_ERRORS.ORA_01855],
  ['HH AM', '10 P.M.', ORACLE_ERRORS.ORA_01855],
  ['HH A.M.', '10 PM', ORACLE_ERRORS.ORA_01855],
  ['YYYY AD', '2024 XX', ORACLE_ERRORS.ORA_01856],
  ['YYYY B.C.', '0005 AD', ORACLE_ERRORS.ORA_01856],
  ['YYYY AD', '0005 B.C.', ORACLE_ERRORS.ORA_01856],
  ['J YYYY', '2460375 2023', ORACLE_ERRORS.ORA_01831],
  ['J MM', '2460375 04', ORACLE_ERRORS.ORA_01833],
  ['YYYY DDD MM', '2024 065 04', ORACLE_ERRORS.ORA_01833],
  ['J DD', '2460375 06', ORACLE_ERRORS.ORA_01834],
  ['YYYY DDD DD', '2024 065 06', ORACLE_ERRORS.ORA_01834],
  ['D', '2', ORACLE_ERRORS.ORA_01835],
  ['DAY', 'MONDAY', ORACLE_ERRORS.ORA_01835],
  ['DY YYYY-MM-DD', 'MON 2024-03-05', ORACLE_ERRORS.ORA_01835],
  ['HH24 MI SSSSS', '02 00 3600', ORACLE_ERRORS.ORA_01836],
  ['HH AM SSSSS', '01 PM 3600', ORACLE_ERRORS.ORA_01836],
  ['MI SSSSS', '05 3600', ORACLE_ERRORS.ORA_01837],
  ['SS SSSSS', '05 3600', ORACLE_ERRORS.ORA_01838],
  ['yyyy', 'xx', ORACLE_ERRORS.ORA_01841],
  ['YYYY-MM', 'xx-03', ORACLE_ERRORS.ORA_01841],
  ['yy', 'xx', ORACLE_ERRORS.ORA_01841],
  ['rr', 'xx', ORACLE_ERRORS.ORA_01841],
  ['rrrr', 'xx', ORACLE_ERRORS.ORA_01841],
  ['yyy', 'xx', ORACLE_ERRORS.ORA_01841],
  ['y', 'xx', ORACLE_ERRORS.ORA_01841],
  ['syyyy', 'xx', ORACLE_ERRORS.ORA_01858],
  ['Y,YYY', 'xx', ORACLE_ERRORS.ORA_01858],
  ['mm', 'xx', ORACLE_ERRORS.ORA_01858],
  ['dd', 'xx', ORACLE_ERRORS.ORA_01858],
  ['hh24', 'xx', ORACLE_ERRORS.ORA_01858],
  ['mi', 'xx', ORACLE_ERRORS.ORA_01858],
  ['ss', 'xx', ORACLE_ERRORS.ORA_01858],
  ['ddd', 'xx', ORACLE_ERRORS.ORA_01858],
  ['j', 'xx', ORACLE_ERRORS.ORA_01858],
  ['d', 'xx', ORACLE_ERRORS.ORA_01858],
  ['sssss', 'xx', ORACLE_ERRORS.ORA_01858],
];

describe('TO_DATE reads the captured texts', () => {
  for (const [format, text, expected] of READ) {
    it(`${format} reads ${JSON.stringify(text)} as ${expected}`, () => {
      expect(toDate(format, text)).toBe(expected);
    });
  }

  it('an empty text is NULL', () => {
    expect(toDate('YYYY-MM-DD', '')).toBeNull();
  });
});

describe('TO_DATE refuses with the captured error', () => {
  for (const [format, text, error] of REFUSED) {
    it(`${format} on ${JSON.stringify(text)} raises ${error.slice(0, 9)}`, () => {
      expect(() => toDate(format, text)).toThrow(error);
    });
  }
});

describe('TO_TIMESTAMP reads fractions and refuses the zone', () => {
  it('X and FF read the fraction, printed on nine digits', () => {
    expect(toTimestamp('YYYY-MM-DD HH24:MI:SSXFF', '2024-03-05 13:04:05.12')).toBe('2024-03-05 13:04:05.120000000');
  });

  it('FF3 reads three digits and leaves the rest unconverted', () => {
    expect(() => toTimestamp('YYYY-MM-DD HH24:MI:SS.FF3', '2024-03-05 13:04:05.123456')).toThrow(ORACLE_ERRORS.ORA_01830);
  });

  it('FF reads nine digits at most', () => {
    expect(() => toTimestamp('YYYY-MM-DD HH24:MI:SS.FF', '2024-03-05 13:04:05.1234567891')).toThrow(ORACLE_ERRORS.ORA_01830);
  });

  it('TZH is refused', () => {
    expect(() => toTimestamp('YYYY-MM-DD TZH', '2024-03-05 +02')).toThrow(ORACLE_ERRORS.ORA_01821);
  });
});

describe('SQL*Plus puts the marker where Oracle does', () => {
  const marked = (statement: string, column: number, error: string): void => {
    expect(sqlplus(statement).slice(0, 4)).toEqual([
      statement.replace(/;$/, ''),
      `${' '.repeat(column)}*`,
      'ERROR at line 1:',
      error,
    ]);
  };

  it('a text that does not match its format: under the text', () => {
    marked("SELECT TO_DATE('2024x03','YYYY-MM') FROM dual;", 15, ORACLE_ERRORS.ORA_01861);
  });

  it('a text that ends too early: under the text', () => {
    marked("SELECT TO_DATE('2024','YYYY-MM-DD') FROM dual;", 15, ORACLE_ERRORS.ORA_01840);
  });

  it('a non-numeric field: under the text', () => {
    marked("SELECT TO_DATE('2024-xx-05','YYYY-MM-DD') FROM dual;", 15, ORACLE_ERRORS.ORA_01858);
  });

  it('an element TO_DATE cannot read: under the format', () => {
    marked("SELECT TO_DATE('1','Q') FROM dual;", 19, ORACLE_ERRORS.ORA_01820);
  });

  it('HH24 with a meridian: under the format', () => {
    marked("SELECT TO_DATE('13 PM','HH24 AM') FROM dual;", 23, ORACLE_ERRORS.ORA_01818);
  });

  it('an element given twice: under the format', () => {
    marked("SELECT TO_DATE('3 3','D D') FROM dual;", 21, ORACLE_ERRORS.ORA_01810);
  });

  it('a zone element in TO_TIMESTAMP: under the text', () => {
    marked("SELECT TO_TIMESTAMP('2024-03-05 +02','YYYY-MM-DD TZH') FROM dual;", 20, ORACLE_ERRORS.ORA_01821);
  });
});
