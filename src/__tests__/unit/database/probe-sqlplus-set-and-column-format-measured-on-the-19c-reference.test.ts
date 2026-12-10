/*
 * Probe: the SQL*Plus formatting commands (SET LINESIZE, PAGESIZE, WRAP, HEADING, TAB, TRIMSPOOL and COLUMN ... FORMAT / CLEAR) and the
 * refusal of the values they cannot take. Authority: the SQL*Plus 19c User's Guide and Reference (COLUMN, SET system variable summary,
 * SQL*Plus error messages pages), and the 19c captures already pinned for the refusal of TAB and TRIMOUT (`t19z.out`).
 *
 * What was measured on the simulator before the change: an ON/OFF option other than TAB and TRIMOUT took any word (`SET HEADING maybe`
 * switched the heading on, `SET TRIMSPOOL maybe` off), where the client answers SP2-0265 for every ON/OFF option and keeps the value;
 * `SET WRA OFF` was unknown although the reference spells the option WRA[P]; `SET PAGESIZE xyz` (likewise NUMWIDTH and LONG) silently
 * put the default back, where the reference documents SP2-0268 "option not a valid number" for a parameter that is not an integer;
 * `COLUMN sal FORMAT zz` and `COLUMN hiredate FORMAT DD/MM/YYYY` were stored, where the reference allows An and the number format
 * elements of its Table 12-1 only and answers SP2-0246 for anything else (a date model belongs in TO_CHAR or NLS_DATE_FORMAT), keeping
 * the definition the column had.
 *
 * Discriminated with `git stash`: 5 of 12 cases fail before the change, the five REFUSAL cases that measure a refusal. Pass either way:
 * the WITNESS cases, which prove the lab and the formatting the change must not disturb (An / 999999 / 99,999.99 widths and alignment
 * with the `#` of a value that does not fit, COLUMN CLEAR, headings repeated per page with an exact row count and FEEDBACK at its
 * default of 6, HEADING OFF keeping the widths, WRAP ON folding a long value then RECSEP, WRAP OFF cutting it, the refusal of TAB already
 * in place, settings that belong to one session only), and the last REFUSAL case, a non-regression guard: the An, quoted, number,
 * group/decimal, scientific, sign, currency, fill, Roman, hexadecimal, shift, TM and Julian DATE forms of Table 12-1 stay accepted.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { typed } from '@/__tests__/support/sqlplusTyping';

let server: LinuxServer;

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  Logger.reset();
  server = new LinuxServer('linux-server', 'fmt', 100, 100);
});

const EMPLOYEES = [
  "CREATE TABLE emp42 (empno NUMBER(4), ename VARCHAR2(10), job VARCHAR2(9), sal NUMBER(8,2), hiredate DATE, notes VARCHAR2(40));",
  "INSERT INTO emp42 VALUES (7369, 'SMITH', 'CLERK', 800, DATE '1980-12-17', 'short');",
  "INSERT INTO emp42 VALUES (7499, 'ALLEN', 'SALESMAN', 1600, DATE '1981-02-20', 'a note far longer than its column');",
  "INSERT INTO emp42 VALUES (7521, 'WARD', 'SALESMAN', 1250.5, DATE '1981-02-22', NULL);",
  "INSERT INTO emp42 VALUES (7566, 'JONES', 'MANAGER', 2975, DATE '1981-04-02', 'x');",
  "INSERT INTO emp42 VALUES (7698, 'BLAKE', 'MANAGER', 28500.75, DATE '1981-05-01', 'y');",
  "INSERT INTO emp42 VALUES (7782, 'CLARK', NULL, 123456.78, NULL, 'z');",
  'COMMIT;',
];

function session(): SqlPlusSubShell {
  return SqlPlusSubShell.create(server, ['/', 'as', 'sysdba']).subShell;
}

function lab(): SqlPlusSubShell {
  const shell = session();
  EMPLOYEES.forEach((line) => typed(shell, line));
  return shell;
}

const run = (shell: SqlPlusSubShell, line: string): string[] => typed(shell, line).split('\n').map((text) => text.trimEnd());

describe('SET and COLUMN FORMAT, as the 19c reference describes them', () => {
  it('WITNESS: An widens a character column, a number format gives its width plus the sign, right-justified', () => {
    const shell = lab();
    run(shell, 'COLUMN ename FORMAT A15');
    run(shell, 'COLUMN sal FORMAT 99,999.99');
    run(shell, 'COLUMN empno FORMAT 999999');
    expect(run(shell, 'SELECT empno, ename, sal FROM emp42 ORDER BY empno;')).toEqual([
      '',
      '  EMPNO ENAME                  SAL',
      '------- --------------- ----------',
      '   7369 SMITH               800.00',
      '   7499 ALLEN             1,600.00',
      '   7521 WARD              1,250.50',
      '   7566 JONES             2,975.00',
      '   7698 BLAKE            28,500.75',
      '   7782 CLARK           ##########',
      '',
      '6 rows selected.',
      '',
    ]);
    expect(run(shell, 'SELECT ename, sal FROM emp42 WHERE empno < 7500 ORDER BY empno;')).toEqual(['', 'ENAME                  SAL', '--------------- ----------', 'SMITH               800.00', 'ALLEN             1,600.00', '']);
  });

  it('WITNESS: a definition lasts until COLUMN ... CLEAR, which puts the column back to its default', () => {
    const shell = lab();
    run(shell, 'COLUMN ename FORMAT A15');
    run(shell, 'COLUMN sal FORMAT 99,999.99');
    expect(run(shell, 'SELECT ename, sal FROM emp42 WHERE empno = 7369;')).toEqual(['', 'ENAME                  SAL', '--------------- ----------', 'SMITH               800.00', '']);
    expect(run(shell, 'SELECT ename, sal FROM emp42 WHERE empno = 7369;')).toEqual(['', 'ENAME                  SAL', '--------------- ----------', 'SMITH               800.00', '']);
    run(shell, 'COLUMN ename CLEAR');
    run(shell, 'COLUMN sal CLEAR');
    expect(run(shell, 'COLUMN sal')).toEqual(["SP2-0046: COLUMN 'sal' not defined"]);
    expect(run(shell, 'SELECT ename, sal FROM emp42 WHERE empno = 7369;')).toEqual(['', 'ENAME             SAL', '---------- ----------', 'SMITH             800', '']);
  });

  it('WITNESS: headings are repeated once per page of PAGESIZE lines, not after every row, and the count stays exact', () => {
    const shell = lab();
    run(shell, 'SET PAGESIZE 6');
    const out = run(shell, 'SELECT ename, job FROM emp42 ORDER BY empno;');
    expect(out.filter((line) => line === 'ENAME      JOB')).toHaveLength(2);
    expect(out.filter((line) => /^(SMITH|ALLEN|WARD|JONES|BLAKE|CLARK)\b/.test(line))).toHaveLength(6);
    expect(out.at(-2)).toBe('6 rows selected.');
    run(shell, 'SET PAGESIZE 0');
    expect(run(shell, 'SELECT ename FROM emp42 WHERE empno < 7500 ORDER BY empno;')).toEqual(['SMITH', 'ALLEN', '']);
  });

  it('WITNESS: HEADING OFF drops the heading and keeps the widths; WRAP OFF cuts a long value, WRAP ON folds it', () => {
    const shell = lab();
    run(shell, 'COLUMN notes FORMAT A12');
    run(shell, 'SET HEADING OFF');
    expect(run(shell, 'SELECT ename, notes FROM emp42 WHERE empno = 7369;')).toEqual(['', 'SMITH      short', '']);
    run(shell, 'SET HEADING ON');
    expect(run(shell, 'SELECT notes FROM emp42 WHERE empno = 7499;')).toEqual(['', 'NOTES', '------------', 'a note far l', 'onger than i', 'ts column', '', '']);
    run(shell, 'SET WRAP OFF');
    expect(run(shell, 'SELECT notes FROM emp42 WHERE empno = 7499;')).toEqual(['', 'NOTES', '------------', 'a note far l', '']);
  });

  it('WITNESS: SET TAB refuses what is neither ON nor OFF', () => {
    expect(run(session(), 'SET TAB maybe')).toEqual(['SP2-0265: tab must be set ON or OFF']);
  });

  it('WITNESS: SET and COLUMN belong to the session that typed them', () => {
    const first = lab();
    const second = session();
    run(first, 'SET LINESIZE 40');
    run(first, 'SET PAGESIZE 5');
    run(first, 'COLUMN ename FORMAT A15');
    expect(run(second, 'SHOW LINESIZE')).toEqual(['linesize 80']);
    expect(run(second, 'SHOW PAGESIZE')).toEqual(['pagesize 14']);
    expect(run(second, 'COLUMN ename')).toEqual(["SP2-0046: COLUMN 'ename' not defined"]);
    expect(run(first, 'SHOW LINESIZE')).toEqual(['linesize 40']);
  });

  it('REFUSAL: every ON/OFF option answers SP2-0265 to another word and keeps its value', () => {
    const shell = session();
    run(shell, 'SET HEADING OFF');
    run(shell, 'SET TRIMSPOOL ON');
    expect(run(shell, 'SET HEADING maybe')).toEqual(['SP2-0265: heading must be set ON or OFF']);
    expect(run(shell, 'SET HEA maybe')).toEqual(['SP2-0265: heading must be set ON or OFF']);
    expect(run(shell, 'SET WRAP maybe')).toEqual(['SP2-0265: wrap must be set ON or OFF']);
    expect(run(shell, 'SET TRIMSPOOL maybe')).toEqual(['SP2-0265: trimspool must be set ON or OFF']);
    expect(run(shell, 'SET ECHO maybe')).toEqual(['SP2-0265: echo must be set ON or OFF']);
    expect(run(shell, 'SET VERIFY maybe')).toEqual(['SP2-0265: verify must be set ON or OFF']);
    expect(run(shell, 'SET TERMOUT maybe')).toEqual(['SP2-0265: termout must be set ON or OFF']);
    expect(run(shell, 'SET TIMING maybe')).toEqual(['SP2-0265: timing must be set ON or OFF']);
    expect(run(shell, 'SHOW HEADING')).toEqual(['heading OFF']);
    expect(run(shell, 'SHOW WRAP')).toEqual(['wrap : lines will be wrapped']);
    expect(run(shell, 'SHOW TRIMSPOOL')).toEqual(['trimspool ON']);
  });

  it('REFUSAL: WRA is the abbreviation of WRAP', () => {
    const shell = session();
    expect(run(shell, 'SET WRA OFF')).toEqual(['']);
    expect(run(shell, 'SHOW WRAP')).toEqual(['wrap : lines will be truncated']);
    expect(run(shell, 'SHOW WRA')).toEqual(['wrap : lines will be truncated']);
  });

  it('REFUSAL: a numeric option answers SP2-0268 to a value that is not a number and keeps its value', () => {
    const shell = session();
    run(shell, 'SET PAGESIZE 20');
    run(shell, 'SET NUMWIDTH 12');
    run(shell, 'SET LONG 500');
    expect(run(shell, 'SET PAGESIZE xyz')).toEqual(['SP2-0268: pagesize option not a valid number']);
    expect(run(shell, 'SET PAGES 10x')).toEqual(['SP2-0268: pagesize option not a valid number']);
    expect(run(shell, 'SET NUMWIDTH wide')).toEqual(['SP2-0268: numwidth option not a valid number']);
    expect(run(shell, 'SET LONG much')).toEqual(['SP2-0268: long option not a valid number']);
    expect(run(shell, 'SHOW PAGESIZE')).toEqual(['pagesize 20']);
    expect(run(shell, 'SHOW NUMWIDTH')).toEqual(['numwidth 12']);
    expect(run(shell, 'SHOW LONG')).toEqual(['long 500']);
  });

  it('REFUSAL: a FORMAT that is neither An nor a number format answers SP2-0246 and keeps the definition', () => {
    const shell = lab();
    run(shell, 'COLUMN sal FORMAT 99,999.99');
    expect(run(shell, 'COLUMN sal FORMAT zz')).toEqual(['SP2-0246: Illegal FORMAT string "zz"']);
    expect(run(shell, 'COLUMN sal')).toEqual(['COLUMN\t sal ON', 'FORMAT\t 99,999.99']);
    expect(run(shell, 'SELECT sal FROM emp42 WHERE empno = 7369;')).toEqual(['', '       SAL', '----------', '    800.00', '']);
  });

  it('REFUSAL: a date model is not a COLUMN format; the date keeps NLS_DATE_FORMAT', () => {
    const shell = lab();
    expect(run(shell, 'COLUMN hiredate FORMAT DD/MM/YYYY')).toEqual(['SP2-0246: Illegal FORMAT string "DD/MM/YYYY"']);
    expect(run(shell, 'COLUMN hiredate')).toEqual(["SP2-0046: COLUMN 'hiredate' not defined"]);
    expect(run(shell, 'SELECT hiredate FROM emp42 WHERE empno = 7369;')).toEqual(['', 'HIREDATE', '---------', '17-DEC-80', '']);
  });

  it('REFUSAL: the An, number and dual-currency forms stay accepted', () => {
    const shell = lab();
    for (const format of ['A1', 'a20', "'A10'", '999', '0999', '$9,999.99', '9G999D99', '9.99EEEE', '999MI', 'S999', '999PR', 'B999', 'L999', 'FM999', 'RN', 'XXXX', '99V99', 'TM', 'DATE']) {
      expect(run(shell, `COLUMN sal FORMAT ${format}`)).toEqual(['']);
    }
  });
});
