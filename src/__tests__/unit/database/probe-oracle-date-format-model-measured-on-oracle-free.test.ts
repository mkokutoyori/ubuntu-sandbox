/*
 * Probe - the Oracle date format model (TO_CHAR, NLS_DATE_FORMAT), measured on Oracle Database Free 23.26.4 (container `ofree`, NLS_LANG
 * unset, database AL32UTF8), the version the other Oracle probes are measured on.
 * Before the fix, formatDateWithPattern replaced a dozen upper-case elements by regular expressions, and both TO_CHAR paths upper-cased the
 * format first: case (Month, mon), FM, TH/SP/SPTH, SYYYY, ISO years, quoted text, the J/W/Q/CC/SSSSS/RM/YEAR elements and the DL/DS/TS
 * shorthands were lost or printed literally, an unknown letter or a digit was copied instead of raising ORA-01821, the fractional
 * seconds of a TIMESTAMP were cut to milliseconds, ALTER SESSION SET NLS_DATE_FORMAT upper-cased its value and accepted anything, and an
 * ALTER SESSION SET error was echoed with an `ERROR at line 1:` marker where SQL*Plus prints `ERROR:` alone, and TO_DATE wrote a year
 * below 1000 on fewer than four digits, which no date reader recognised afterwards.
 * Every expected text below is a line of the captures (fmts.out, extra*.out, years.out), the value is reached through SELECT TO_CHAR on
 * the database and through the SQL*Plus client, never through the model's own functions.
 * Discriminated with git stash of src/database and src/terminal: 156 of the 180 cases fall before the fix. Pass either way, 24:
 * the 13 captured formats made only of upper-case elements the regular expressions already replaced (DD-MON-RR, MON, DY, DD/MM/YYYY
 * HH24:MI:SS, DD.MM.YYYY and HH24MISS at both instants, HH:MI AM in the morning, whose AM was copied as text); 10 measured formats whose
 * text the old formatter copied and Oracle happens to print the same (AD, DDTH-MM, DDTH*MM, DD-|MM, DD<>|~^, DD\MM, DD*MM#YY_(),
 * DD+MM=YY%, DD[]{}!?@$&<>|~^, DD'MM: punctuation is a literal, a pipe after a literal is kept); and the WITNESS of the default
 * DD-MON-RR display. One measured case is not in the probe: Oracle refuses X and FF in the format of a DATE (ORA-01821), and the
 * simulator accepts them in TO_CHAR because a value does not carry whether it is a DATE or a TIMESTAMP (TODO.md [oracle-date-subject]);
 * NLS_DATE_FORMAT, which only formats DATEs, refuses them.
 * Merge with the other branch (2d0a9a71e), which carried its own date model: the two are one, and seven zone cases (tz.out) are
 * added. On this branch's parent (2fdb05ede) 3 of the 187 fall, the three zone renderings (TZH, TZM and TZR were unknown letters there);
 * the 9-digit FF and the three refusals of a value without a zone pass. On the other parent 69 fall: 64 of the 180 earlier cases, TZD
 * printed as the offset (Oracle prints nothing for an offset-only zone), FF on six digits, and '+00:00' for a value that carries no
 * zone; its TZH:TZM TZR and tzh tzr pass. Lines are compared without trailing blanks, as SQL*Plus prints them under its default
 * TRIMOUT ON: the merged renderer pads a DATE column to the width of its format.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { OracleDatabase } from '@/database/oracle/OracleDatabase';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let db: OracleDatabase;
let executor: ReturnType<OracleDatabase['connectAsSysdba']>['executor'];

beforeEach(() => {
  resetAllOracleInstances();
  db = new OracleDatabase();
  db.instance.startup();
  executor = db.connectAsSysdba().executor;
});

const quoted = (text: string): string => `'${text.replace(/'/g, "''")}'`;

function toChar(value: string, format: string): string {
  return String(db.executeSql(executor, `SELECT TO_CHAR(${value}, ${quoted(format)}) FROM dual`).rows[0][0]);
}

function sqlplus(lines: readonly string[]): string[] {
  const shell = SqlPlusSubShell.create(new LinuxServer('linux-server', 'db', 100, 100), ['/', 'as', 'sysdba']).subShell;
  return lines.flatMap((line) => shell.processLine(line).output).map((line) => line.trimEnd());
}

const MORNING = "TO_DATE('2026-01-04 07:08:09', 'YYYY-MM-DD HH24:MI:SS')";
const AFTERNOON = "TO_DATE('2026-12-03 15:04:05', 'YYYY-MM-DD HH24:MI:SS')";
const MORNING_TIMESTAMP = "TIMESTAMP '2026-01-04 07:08:09.123456'";
const AFTERNOON_TIMESTAMP = "TIMESTAMP '2026-12-03 15:04:05.500000'";
const SUNDAY = "DATE '2026-01-04'";

const CAPTURED: readonly (readonly [string, readonly (readonly [string, string])[]])[] = [
  [MORNING, [
    ['DD-MON-RR', '04-JAN-26'],
    ['Month', 'January  '],
    ['MONTH', 'JANUARY  '],
    ['month', 'january  '],
    ['Mon', 'Jan'],
    ['mon', 'jan'],
    ['MON', 'JAN'],
    ['Day', 'Sunday   '],
    ['DAY', 'SUNDAY   '],
    ['day', 'sunday   '],
    ['DY', 'SUN'],
    ['Dy', 'Sun'],
    ['dy', 'sun'],
    ['fmDD Month YYYY', '4 January 2026'],
    ['fmMonth', 'January'],
    ['HH:MI AM', '07:08 AM'],
    ['HH12:MI:SS P.M.', '07:08:09 A.M.'],
    ['hh:mi pm', '07:08 am'],
    ['a.m.', 'a.m.'],
    ['J', '2461045'],
    ['WW IW W D DDD', '01 01 1 1 004'],
    ['Q', '1'],
    ['CC', '21'],
    ['YYYY "year"', '2026 year'],
    ['"Le "DD', 'Le 04'],
    ['SSSSS', '25689'],
    ['DD/MM/YYYY HH24:MI:SS', '04/01/2026 07:08:09'],
    ['YYYY-MM-DD"T"HH24:MI:SS', '2026-01-04T07:08:09'],
    ['RRRR YY Y YYY', '2026 26 6 026'],
    ['fmDay, DD Month YYYY', 'Sunday, 4 January 2026'],
    ['DD.MM.YYYY', '04.01.2026'],
    ['Ddspth', 'Fourth'],
    ['DD-Mon-YYYY', '04-Jan-2026'],
    ['MON-DD fmMON-DD', 'JAN-04 JAN-4'],
    ['HH24MISS', '070809'],
    ['SYYYY', ' 2026'],
    ['IYYY', '2026'],
    ['FMDD', '4'],
    ['fmdd-fmmm', '4-01'],
  ]],
  [MORNING_TIMESTAMP, [
    ['FF', '123456000'],
    ['FF3', '123'],
    ['FF6', '123456'],
    ['HH.MI.SSXFF AM', '07.08.09.123456000 AM'],
    ['HH24:MI:SS.FF2', '07:08:09.12'],
    ['X', '.'],
  ]],
  [AFTERNOON, [
    ['DD-MON-RR', '03-DEC-26'],
    ['Month', 'December '],
    ['MONTH', 'DECEMBER '],
    ['month', 'december '],
    ['Mon', 'Dec'],
    ['mon', 'dec'],
    ['MON', 'DEC'],
    ['Day', 'Thursday '],
    ['DAY', 'THURSDAY '],
    ['day', 'thursday '],
    ['DY', 'THU'],
    ['Dy', 'Thu'],
    ['dy', 'thu'],
    ['fmDD Month YYYY', '3 December 2026'],
    ['fmMonth', 'December'],
    ['HH:MI AM', '03:04 PM'],
    ['HH12:MI:SS P.M.', '03:04:05 P.M.'],
    ['hh:mi pm', '03:04 pm'],
    ['a.m.', 'p.m.'],
    ['J', '2461378'],
    ['WW IW W D DDD', '49 49 1 5 337'],
    ['Q', '4'],
    ['CC', '21'],
    ['YYYY "year"', '2026 year'],
    ['"Le "DD', 'Le 03'],
    ['SSSSS', '54245'],
    ['DD/MM/YYYY HH24:MI:SS', '03/12/2026 15:04:05'],
    ['YYYY-MM-DD"T"HH24:MI:SS', '2026-12-03T15:04:05'],
    ['RRRR YY Y YYY', '2026 26 6 026'],
    ['fmDay, DD Month YYYY', 'Thursday, 3 December 2026'],
    ['DD.MM.YYYY', '03.12.2026'],
    ['Ddspth', 'Third'],
    ['DD-Mon-YYYY', '03-Dec-2026'],
    ['MON-DD fmMON-DD', 'DEC-03 DEC-3'],
    ['HH24MISS', '150405'],
    ['SYYYY', ' 2026'],
    ['IYYY', '2026'],
    ['FMDD', '3'],
    ['fmdd-fmmm', '3-12'],
  ]],
  [AFTERNOON_TIMESTAMP, [
    ['FF', '500000000'],
    ['FF3', '500'],
    ['FF6', '500000'],
    ['HH.MI.SSXFF AM', '03.04.05.500000000 PM'],
    ['HH24:MI:SS.FF2', '15:04:05.50'],
    ['X', '.'],
  ]],
];

describe('TO_CHAR renders every element of fmts.out as Oracle does', () => {
  for (const [value, cases] of CAPTURED) {
    for (const [format, expected] of cases) {
      it(`${format} of ${value}`, () => {
        expect(toChar(value, format)).toBe(expected);
      });
    }
  }
});

const MEASURED: readonly (readonly [string, string, string])[] = [
  [SUNDAY, 'I', '6'],
  [SUNDAY, 'IY', '26'],
  [SUNDAY, 'IYY', '026'],
  [SUNDAY, 'AD', 'AD'],
  [SUNDAY, 'B.C.', 'A.D.'],
  [SUNDAY, 'RM', 'I   '],
  [SUNDAY, 'fmRM', 'I'],
  [SUNDAY, 'Rm', 'I   '],
  [SUNDAY, 'YEAR', 'TWENTY TWENTY-SIX'],
  [SUNDAY, 'SYEAR', ' TWENTY TWENTY-SIX'],
  [SUNDAY, 'SCC', ' 21'],
  [SUNDAY, 'Y,YYY', '2,026'],
  [SUNDAY, 'DL', 'Sunday, January 04, 2026'],
  [SUNDAY, 'fmDL', 'Sunday   , January   4, 2026'],
  [SUNDAY, 'dl', 'Sunday, January 04, 2026'],
  [SUNDAY, 'DS', '1/4/2026'],
  [SUNDAY, 'fmDS', '01/04/2026'],
  [SUNDAY, 'TS', '12:00:00 AM'],
  [SUNDAY, 'fmTS', '12:0:0 AM'],
  [SUNDAY, 'DS DL', '1/4/2026 Sunday, January 04, 2026'],
  ["DATE '2026-06-04'", 'fmRM rm Rm "|" Year year YEAR "|" a.d. Ad bc "|" Iyyy iy',
    'VI vi Vi | Twenty Twenty-Six twenty twenty-six TWENTY TWENTY-SIX | a.d. Ad ad | 2026 26'],
  [SUNDAY, 'SCCSP|ISP|IYSP|IYYSP|SCCTH|ITH|Y,YYYTH|Sccsp', 'TWENTY-ONESIXTWENTY-SIXTWENTY-SIX 21S6TH2,026THTwenty-One'],
  [SUNDAY, 'DDSP|MM', 'FOUR01'],
  [SUNDAY, 'DDSP-MM', 'FOUR-01'],
  [SUNDAY, 'DDTH|MM', '04TH01'],
  [SUNDAY, 'DDTH-MM', '04TH-01'],
  [SUNDAY, 'DD|MM', '0401'],
  [SUNDAY, 'SCCTH', ' 21S'],
  [SUNDAY, 'SCCTH-MM', ' 21S-01'],
  [SUNDAY, 'SYYYYTH', ' 2026T'],
  [SUNDAY, 'DDTH*MM', '04TH*01'],
  [SUNDAY, 'DDSPTH.MM', 'FOURTH.01'],
  [SUNDAY, 'DDTH"x"MM', '04THx01'],
  [SUNDAY, 'MM|DD|YY', '010426'],
  [SUNDAY, 'MMTH||DD', '01ST|04'],
  [SUNDAY, 'DD|', '04'],
  [SUNDAY, '|DD', '04'],
  [SUNDAY, 'DD||MM', '04|01'],
  [SUNDAY, 'DD|||MM', '04||01'],
  [SUNDAY, 'DD|-MM', '04-01'],
  [SUNDAY, 'DD-|MM', '04-|01'],
  [SUNDAY, 'DD|~MM', '04~01'],
  [SUNDAY, 'DD<>|~^', '04<>|~^'],
  [SUNDAY, 'DD\\MM', '04\\01'],
  [SUNDAY, 'DD"|"MM', '04|01'],
  [SUNDAY, 'DS|DD', '1/4/202604'],
  [SUNDAY, 'fmDD|"a"|MM', '4a|1'],
  [SUNDAY, '"a"|MM', 'a|01'],
  [SUNDAY, 'fmRM|fmRM', 'II   '],
  [SUNDAY, 'Syear|syear', ' Twenty Twenty-Six twenty twenty-six'],
  [SUNDAY, 'fmSYYYY|SYYYY|fmSCC|SCC', ' 2026 2026 21 21'],
  [SUNDAY, 'Y,YYYSP', 'TWO THOUSAND TWENTY-SIX'],
  [SUNDAY, 'DSP', 'ONE'],
  [SUNDAY, 'FXDD-MM', '04-01'],
  [SUNDAY, 'SCCSPTH', 'TWENTY-FIRST'],
  [SUNDAY, 'DD*MM#YY_()', '04*01#26_()'],
  [SUNDAY, 'DD+MM=YY%', '04+01=26%'],
  [SUNDAY, 'DD[]{}!?@$&<>|~^', '04[]{}!?@$&<>|~^'],
  [SUNDAY, 'DD"abc', '04abc'],
  [SUNDAY, "DD'MM", "04'01"],
  [SUNDAY, 'DDSPTH', 'FOURTH'],
  ["DATE '2026-01-01'", 'DDSPTH', 'FIRST'],
  ["DATE '2026-01-22'", 'DDSPTH', 'TWENTY-SECOND'],
  ["DATE '2026-01-14'", 'DDTH|DDSPTH', '14THFOURTEENTH'],
  [SUNDAY, 'DDDSPTH', 'FOURTH'],
  ["DATE '2026-12-31'", 'DDDSP', 'THREE HUNDRED SIXTY-FIVE'],
  ["DATE '2027-01-01'", 'IYYY IW I IY IYY YYYY', '2026 53 6 26 026 2027'],
  ["DATE '2024-12-30'", 'IYYY IW I IY IYY YYYY', '2025 01 5 25 025 2024'],
  ["TIMESTAMP '2026-01-04 01:02:03.5'", 'DD x ff3', '04 . 500'],
];

describe('TO_CHAR renders the elements, shorthands and separators measured one by one', () => {
  for (const [value, format, expected] of MEASURED) {
    it(`${format} of ${value}`, () => {
      expect(toChar(value, format)).toBe(expected);
    });
  }
});

const YEARS: readonly (readonly [string, string, string, string, string])[] = [
  ['2000', 'TWO THOUSAND', 'TWO THOUSAND', ' 20', '2,000'],
  ['2005', 'TWO THOUSAND FIVE', 'TWO THOUSAND FIVE', ' 21', '2,005'],
  ['2010', 'TWENTY TEN', 'TWO THOUSAND TEN', ' 21', '2,010'],
  ['1900', 'ONE THOUSAND NINE HUNDRED', 'ONE THOUSAND NINE HUNDRED', ' 19', '1,900'],
  ['1905', 'ONE THOUSAND NINE HUNDRED FIVE', 'ONE THOUSAND NINE HUNDRED FIVE', ' 20', '1,905'],
  ['1999', 'NINETEEN NINETY-NINE', 'ONE THOUSAND NINE HUNDRED NINETY-NINE', ' 20', '1,999'],
  ['2101', 'TWO THOUSAND ONE HUNDRED ONE', 'TWO THOUSAND ONE HUNDRED ONE', ' 22', '2,101'],
  ['0012', 'TWELVE', 'TWELVE', ' 01', '0,012'],
  ['1066', 'TEN SIXTY-SIX', 'ONE THOUSAND SIXTY-SIX', ' 11', '1,066'],
  ['0999', 'NINE NINETY-NINE', 'NINE HUNDRED NINETY-NINE', ' 10', '0,999'],
];

describe('YEAR spells a year in two halves unless its last two digits are below ten (years.out)', () => {
  for (const [year, spelledYear, spelledNumber, century, grouped] of YEARS) {
    it(`year ${year}`, () => {
      const value = `TO_DATE('${year}-06-15', 'YYYY-MM-DD')`;
      expect(toChar(value, 'YEAR|YYYYSP|SCC|Y,YYY')).toBe(`${spelledYear}${spelledNumber}${century}${grouped}`);
    });
  }
});

describe('a format Oracle does not recognise is refused, never copied', () => {
  const refused: readonly (readonly [string, string, string])[] = [
    [SUNDAY, 'DD9', 'ORA-01821: date format not recognized'],
    [SUNDAY, 'SYEARTH', 'ORA-01821: date format not recognized'],
    [SUNDAY, 'RMTH', 'ORA-01821: date format not recognized'],
    [SUNDAY, 'E', 'ORA-01822: era format code is not valid with this calendar'],
  ];
  for (const [value, format, error] of refused) {
    it(`${format} raises ${error.slice(0, 9)}`, () => {
      expect(() => toChar(value, format)).toThrow(error);
    });
  }
});

const PARIS_SPRING = "TIMESTAMP '2024-03-05 13:04:05.123456 +02:00'";

describe('the zone elements read the offset the value carries (tz.out)', () => {
  const zoned: readonly (readonly [string, string, string])[] = [
    [PARIS_SPRING, 'TZH|TZM|TZR|TZD', '+0200+02:00'],
    ["TIMESTAMP '2024-03-05 13:04:05.123456 -05:30'", 'TZH:TZM TZR', '-05:30 -05:30'],
    [PARIS_SPRING, 'tzh tzr', '+02 +02:00'],
    ["TIMESTAMP '2024-03-05 13:04:05.12'", 'FF', '120000000'],
  ];
  for (const [value, format, expected] of zoned) {
    it(`${format} renders ${JSON.stringify(expected)}`, () => {
      expect(toChar(value, format)).toBe(expected);
    });
  }

  const zoneless: readonly (readonly [string, string])[] = [
    ["TIMESTAMP '2024-03-05 13:04:05.123456'", 'TZH'],
    [SUNDAY, 'DD TZH'],
    [SUNDAY, 'DD TZR'],
  ];
  for (const [value, format] of zoneless) {
    it(`${format} of a value without a zone raises ORA-01821`, () => {
      expect(() => toChar(value, format)).toThrow('ORA-01821: date format not recognized');
    });
  }
});

describe('SQL*Plus: the session date format keeps its case and is checked', () => {
  it('a DATE column follows a mixed-case NLS_DATE_FORMAT, which NLS_SESSION_PARAMETERS shows as typed', () => {
    const output = sqlplus([
      "ALTER SESSION SET NLS_DATE_FORMAT = 'fmMonth ddth, Yyyy';",
      "SELECT DATE '2026-01-04' d FROM dual;",
      "SELECT value FROM nls_session_parameters WHERE parameter = 'NLS_DATE_FORMAT';",
    ]);
    expect(output).toContain('January 4th, 2026');
    expect(output).toContain('fmMonth ddth, Yyyy');
  });

  it('an unknown element is refused with ERROR: alone, and the session keeps its format', () => {
    const output = sqlplus(["ALTER SESSION SET NLS_DATE_FORMAT = 'DD9';", "SELECT DATE '2026-01-04' d FROM dual;"]);
    expect(output.slice(0, 2)).toEqual(['ERROR:', 'ORA-01821: date format not recognized']);
    expect(output).toContain('04-JAN-26');
  });

  it('fractional seconds are refused in a DATE format', () => {
    expect(sqlplus(["ALTER SESSION SET NLS_DATE_FORMAT = 'HH24:MI:SS.FF';"]).slice(0, 2))
      .toEqual(['ERROR:', 'ORA-01821: date format not recognized']);
  });

  it('every ALTER SESSION SET error is printed with ERROR: alone, an unknown time zone too', () => {
    expect(sqlplus(["ALTER SESSION SET TIME_ZONE = 'Not/AZone';"]).slice(0, 2))
      .toEqual(['ERROR:', 'ORA-01882: timezone region not found']);
  });

  it('a TO_CHAR format error points at the format argument', () => {
    const output = sqlplus(["SELECT TO_CHAR(DATE '2026-01-04', 'DD9') v FROM dual;"]);
    expect(output).toEqual([
      "SELECT TO_CHAR(DATE '2026-01-04', 'DD9') v FROM dual",
      '                                  *',
      'ERROR at line 1:',
      'ORA-01821: date format not recognized',
      '',
      '',
    ]);
  });

  it('TO_CHAR keeps the microseconds of a TIMESTAMP literal', () => {
    expect(sqlplus(["SELECT TO_CHAR(TIMESTAMP '2026-01-04 07:08:09.123456', 'HH24:MI:SS.FF6') v FROM dual;"])).toContain('07:08:09.123456');
  });

  it('WITNESS: with no setting a DATE is shown DD-MON-RR', () => {
    expect(sqlplus(["SELECT DATE '2026-01-04' d FROM dual;"])).toContain('04-JAN-26');
  });
});
