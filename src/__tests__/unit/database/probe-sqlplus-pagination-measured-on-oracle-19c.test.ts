/*
 * Probe - how SQL*Plus cuts a result set into pages, measured on Oracle Database 19c Enterprise Edition 19.3.0.0.0 (container `o19c`,
 * image doctorkirk/oracle-19c:19.3, non-CDB ORCL, `sqlplus -s` with SET TAB OFF and SET FEEDBACK OFF). Every expected block is the block
 * the captures t19x, t19y, t20c, t20d, t20e, t20f and t20g printed between two PROMPT markers for the same statement, trailing blanks removed;
 * each capture runs in a session of its own, as it did on 19c.
 * What 19c does, and the simulator now does: a page is NEWPAGE blank lines (NONE prints none; 0 prints a form feed in front of the
 * page's first printed line), then the column headings when at least two lines of the page are left for them, then the body. Every
 * printed line counts against PAGESIZE, the continuation lines of a wrapped row included: a row, a RECSEP line or a COMPUTE line that
 * finds the page full opens the next one, and the BREAK value is printed again on the first row of a page. A SKIP line that is not
 * trailing opens a page like any other line; the trailing ones are all printed, beyond the page if need be, when the page still had
 * room as they began, and none of them otherwise. SKIP PAGE opens a page only when something follows, and two breaks in a row make
 * one. PAGESIZE 0 prints no heading and cuts no page, SKIP PAGE included, but keeps the RECSEP lines. When the column that carries the
 * COMPUTE label is itself computed, the value takes its place and the mark line is made of '-' rather than '*' (t20g).
 * SET NEWP[AGE] takes 0 to 999 or NONE (the whole word, any case), no value meaning 0; out of range answers SP2-0267, anything else
 * SP2-0158 and the usage line, all three texts as 19c printed them.
 * Discrimination (git stash of src/database and src/terminal): 69 of the 180 cases fail before the fix. The 111 that pass either way
 * are 90 SET, BREAK, CLEAR, COLUMN and COMPUTE statements that print nothing (structural), and 21 queries whose rows are one line each and
 * whose page cut the old renderer already got right, kept as witnesses that the lab and the ordinary page are sound: t19x 2, 3, 5,
 * 6, 9, 23, 25, 31, 33; t19y 10, 12, 20, 22, 26; t20c 5, 24, 28; t20d 6, 9, 10; t20e 22. Two things are left out on purpose: t19x 5
 * and 6 compare the head only, because the blank line 19c prints after the row count belongs to the FEEDBACK layout, not to the page;
 * and t20c's 'SET NEWPAGE 1 2', since 19c reads it as two SET options and the simulator does not model a SET of several options.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { resetAllOracleInstances } from '@/terminal/commands/database';

type Compared = 'all' | 'head';

interface Capture {
  readonly name: string;
  readonly cases: readonly (readonly [statement: string, compared: Compared, expected: readonly string[]])[];
}

const CAPTURES: readonly Capture[] = [
  { name: 't19x', cases: [
    ['SET PAGESIZE 6', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 7;', 'all', ['', '         R', '----------', '         1', '         2', '         3', '', '         R', '----------', '         4', '         5', '         6', '', '         R', '----------', '         7']],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 3;', 'all', ['', '         R', '----------', '         1', '         2', '         3']],
    ['SET FEEDBACK 1', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 3;', 'head', ['', '         R', '----------', '         1', '         2', '         3', '', '3 rows selected.']],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 4;', 'head', ['', '         R', '----------', '         1', '         2', '         3', '', '         R', '----------', '         4', '', '4 rows selected.']],
    ['SET FEEDBACK OFF', 'all', []],
    ['SET HEADING OFF', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 7;', 'all', ['', '         1', '         2', '         3', '         4', '         5', '', '         6', '         7']],
    ['SET HEADING ON', 'all', []],
    ['SET PAGESIZE 8', 'all', []],
    ['SET LINESIZE 30', 'all', []],
    ["SELECT RPAD('a', 20, 'a') c1, RPAD('b', 20, 'b') c2, ROWNUM r FROM dual CONNECT BY LEVEL <= 2;", 'all', ['', 'C1', '-'.repeat(20), 'C2', '-'.repeat(20), '         R', '----------', 'aaaaaaaaaaaaaaaaaaaa', '', 'C1', '-'.repeat(20), 'C2', '-'.repeat(20), '         R', '----------', 'bbbbbbbbbbbbbbbbbbbb', '', 'C1', '-'.repeat(20), 'C2', '-'.repeat(20), '         R', '----------', '         1', '', 'C1', '-'.repeat(20), 'C2', '-'.repeat(20), '         R', '----------', '', '', 'C1', '-'.repeat(20), 'C2', '-'.repeat(20), '         R', '----------', 'aaaaaaaaaaaaaaaaaaaa', '', 'C1', '-'.repeat(20), 'C2', '-'.repeat(20), '         R', '----------', 'bbbbbbbbbbbbbbbbbbbb', '', 'C1', '-'.repeat(20), 'C2', '-'.repeat(20), '         R', '----------', '         2', '', 'C1', '-'.repeat(20), 'C2', '-'.repeat(20), '         R', '----------', '']],
    ['COLUMN c1 FORMAT A5', 'all', []],
    ["SELECT 'abcdefghijkl' c1, ROWNUM r FROM dual CONNECT BY LEVEL <= 3;", 'all', ['', 'C1' + ' '.repeat(13) + 'R', '----- ----------', 'abcde          1', 'fghij', 'kl', '', 'abcde          2', '', 'C1' + ' '.repeat(13) + 'R', '----- ----------', 'fghij', 'kl', '', 'abcde          3', 'fghij', '', 'C1' + ' '.repeat(13) + 'R', '----- ----------', 'kl', '']],
    ['SET RECSEP OFF', 'all', []],
    ["SELECT 'abcdefghijkl' c1, ROWNUM r FROM dual CONNECT BY LEVEL <= 3;", 'all', ['', 'C1' + ' '.repeat(13) + 'R', '----- ----------', 'abcde          1', 'fghij', 'kl', 'abcde          2', 'fghij', '', 'C1' + ' '.repeat(13) + 'R', '----- ----------', 'kl', 'abcde          3', 'fghij', 'kl']],
    ['SET RECSEP WRAPPED', 'all', []],
    ['COLUMN c1 CLEAR', 'all', []],
    ['SET LINESIZE 80', 'all', []],
    ['SET PAGESIZE 7', 'all', []],
    ['BREAK ON g SKIP 1', 'all', []],
    ['SELECT MOD(ROWNUM, 2) g, ROWNUM r FROM dual CONNECT BY LEVEL <= 6 ORDER BY 1, 2;', 'all', ['', '         G          R', '---------- ----------', '         0          2', ' '.repeat(20) + '4', ' '.repeat(20) + '6', '', '', '         G          R', '---------- ----------', '         1          1', ' '.repeat(20) + '3', ' '.repeat(20) + '5', '']],
    ['COMPUTE SUM OF r ON g', 'all', []],
    ['SELECT MOD(ROWNUM, 2) g, ROWNUM r FROM dual CONNECT BY LEVEL <= 4 ORDER BY 1, 2;', 'all', ['', '         G          R', '---------- ----------', '         0          2', ' '.repeat(20) + '4', '********** ----------', 'sum' + ' '.repeat(17) + '6', '', '         G          R', '---------- ----------', '', '         1          1', ' '.repeat(20) + '3', '********** ----------', '', '         G          R', '---------- ----------', 'sum' + ' '.repeat(17) + '4', '']],
    ['CLEAR COMPUTES', 'all', []],
    ['CLEAR BREAKS', 'all', []],
    ['SET PAGESIZE 2', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 3;', 'all', ['', '         1', '', '         2', '', '         3']],
    ['SET PAGESIZE 3', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 3;', 'all', ['', '         R', '----------', '         1', '', '         R', '----------', '         2', '', '         R', '----------', '         3']],
    ['SET PAGESIZE 14', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 3;', 'all', ['', '         R', '----------', '         1', '         2', '         3']],
  ] },
  { name: 't19y', cases: [
    ['SET LINESIZE 30', 'all', []],
    ['SET PAGESIZE 6', 'all', []],
    ["SELECT RPAD('a', 20, 'a') c1, RPAD('b', 20, 'b') c2, ROWNUM r FROM dual CONNECT BY LEVEL <= 1;", 'all', ['', 'C1', '-'.repeat(20), 'C2', '-'.repeat(20), '         R', '----------', 'aaaaaaaaaaaaaaaaaaaa', '', 'C1', '-'.repeat(20), 'C2', '-'.repeat(20), '         R', '----------', 'bbbbbbbbbbbbbbbbbbbb', '', 'C1', '-'.repeat(20), 'C2', '-'.repeat(20), '         R', '----------', '         1', '', 'C1', '-'.repeat(20), 'C2', '-'.repeat(20), '         R', '----------', '']],
    ['SET PAGESIZE 7', 'all', []],
    ["SELECT RPAD('a', 20, 'a') c1, RPAD('b', 20, 'b') c2, ROWNUM r FROM dual CONNECT BY LEVEL <= 1;", 'all', ['', 'C1', '-'.repeat(20), 'C2', '-'.repeat(20), '         R', '----------', 'aaaaaaaaaaaaaaaaaaaa', '', 'C1', '-'.repeat(20), 'C2', '-'.repeat(20), '         R', '----------', 'bbbbbbbbbbbbbbbbbbbb', '', 'C1', '-'.repeat(20), 'C2', '-'.repeat(20), '         R', '----------', '         1', '', 'C1', '-'.repeat(20), 'C2', '-'.repeat(20), '         R', '----------', '']],
    ['SET LINESIZE 80', 'all', []],
    ['SET PAGESIZE 1', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 3;', 'all', ['', '         1', '', '         2', '', '         3']],
    ['SET HEADING OFF', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 3;', 'all', ['', '         1', '', '         2', '', '         3']],
    ['SET PAGESIZE 2', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 3;', 'all', ['', '         1', '', '         2', '', '         3']],
    ['SET HEADING ON', 'all', []],
    ['SET PAGESIZE 5', 'all', []],
    ['BREAK ON g', 'all', []],
    ['SELECT MOD(ROWNUM, 2) g, ROWNUM r FROM dual CONNECT BY LEVEL <= 8 ORDER BY 1, 2;', 'all', ['', '         G          R', '---------- ----------', '         0          2', ' '.repeat(20) + '4', '', '         G          R', '---------- ----------', '         0          6', ' '.repeat(20) + '8', '', '         G          R', '---------- ----------', '         1          1', ' '.repeat(20) + '3', '', '         G          R', '---------- ----------', '         1          5', ' '.repeat(20) + '7']],
    ['CLEAR BREAKS', 'all', []],
    ["COLUMN r HEADING 'A|B'", 'all', []],
    ['SET PAGESIZE 4', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 3;', 'all', ['', '         A', '         B', '----------', '         1', '', '         A', '         B', '----------', '         2', '', '         A', '         B', '----------', '         3']],
    ['SET PAGESIZE 3', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 2;', 'all', ['', '         A', '         B', '----------', '         1', '', '         A', '         B', '----------', '         2']],
    ['COLUMN r CLEAR', 'all', []],
    ['SET PAGESIZE 14', 'all', []],
    ['SET RECSEP EACH', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 7;', 'all', ['', '         R', '----------', '         1', '', '         2', '', '         3', '', '         4', '', '         5', '', '         6', '', '         R', '----------', '', '         7', '']],
    ['SET RECSEP WRAPPED', 'all', []],
  ] },
  { name: 't20c', cases: [
    ['SET PAGESIZE 0', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 3;', 'all', ['         1', '         2', '         3']],
    ['BREAK ON g SKIP PAGE', 'all', []],
    ['SET PAGESIZE 14', 'all', []],
    ['SELECT MOD(ROWNUM, 2) g, ROWNUM r FROM dual CONNECT BY LEVEL <= 4 ORDER BY 1, 2;', 'all', ['', '         G          R', '---------- ----------', '         0          2', ' '.repeat(20) + '4', '', '         G          R', '---------- ----------', '         1          1', ' '.repeat(20) + '3']],
    ['SET PAGESIZE 0', 'all', []],
    ['SELECT MOD(ROWNUM, 2) g, ROWNUM r FROM dual CONNECT BY LEVEL <= 4 ORDER BY 1, 2;', 'all', ['         0          2', ' '.repeat(20) + '4', '         1          1', ' '.repeat(20) + '3']],
    ['CLEAR BREAKS', 'all', []],
    ['SET PAGESIZE 14', 'all', []],
    ['SET NEWPAGE 0', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 2;', 'all', ['\f         R', '----------', '         1', '         2']],
    ['SET NEWPAGE 3', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 2;', 'all', ['', '', '', '         R', '----------', '         1', '         2']],
    ['SET NEWPAGE NONE', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 2;', 'all', ['         R', '----------', '         1', '         2']],
    ['SET PAGESIZE 5', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 5;', 'all', ['         R', '----------', '         1', '         2', '         3', '         R', '----------', '         4', '         5']],
    ['SET NEWPAGE 2', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 5;', 'all', ['', '', '         R', '----------', '         1', '', '', '         R', '----------', '         2', '', '', '         R', '----------', '         3', '', '', '         R', '----------', '         4', '', '', '         R', '----------', '         5']],
    ['SHOW NEWPAGE', 'all', ['newpage 2']],
    ['SET NEWPAGE 1', 'all', []],
    ['SET PAGESIZE 6', 'all', []],
    ['BREAK ON g SKIP PAGE', 'all', []],
    ['SELECT MOD(ROWNUM, 2) g, ROWNUM r FROM dual CONNECT BY LEVEL <= 4 ORDER BY 1, 2;', 'all', ['', '         G          R', '---------- ----------', '         0          2', ' '.repeat(20) + '4', '', '         G          R', '---------- ----------', '         1          1', ' '.repeat(20) + '3']],
    ['CLEAR BREAKS', 'all', []],
    ['SET PAGESIZE 5', 'all', []],
    ['SET RECSEP EACH', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 2;', 'all', ['', '         R', '----------', '         1', '', '', '         R', '----------', '         2', '']],
    ['SET PAGESIZE 0', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 2;', 'all', ['         1', '', '         2', '']],
    ['SET RECSEP WRAPPED', 'all', []],
    ['SET PAGESIZE 6', 'all', []],
    ['BREAK ON g SKIP 2', 'all', []],
    ['SELECT MOD(ROWNUM, 2) g, ROWNUM r FROM dual CONNECT BY LEVEL <= 4 ORDER BY 1, 2;', 'all', ['', '         G          R', '---------- ----------', '         0          2', ' '.repeat(20) + '4', '', '', '         G          R', '---------- ----------', '', '         1          1', ' '.repeat(20) + '3']],
    ['CLEAR BREAKS', 'all', []],
    ['SET NEWPAGE 99', 'all', []],
    ['SET NEWPAGE 1000', 'all', ['SP2-0267: newpage option 1000 out of range (0 through 999)']],
    ['SET NEWPAGE x', 'all', ['SP2-0158: unknown SET newpage option "x"', 'Usage: SET NEWP[AGE] { 1 | n | NONE }']],
    ['SET NEWP 1', 'all', []],
    ['SHOW NEWP', 'all', ['newpage 1']],
  ] },
  { name: 't20d', cases: [
    ['SET PAGESIZE 7', 'all', []],
    ['BREAK ON g SKIP 2', 'all', []],
    ['SELECT MOD(ROWNUM, 2) g, ROWNUM r FROM dual CONNECT BY LEVEL <= 3 ORDER BY 1, 2;', 'all', ['', '         G          R', '---------- ----------', '         0          2', '', '', '         1          1', '', '         G          R', '---------- ----------', '         1          3', '', '']],
    ['SELECT MOD(ROWNUM, 2) g, ROWNUM r FROM dual CONNECT BY LEVEL <= 2 ORDER BY 1, 2;', 'all', ['', '         G          R', '---------- ----------', '         0          2', '', '', '         1          1']],
    ['SET PAGESIZE 8', 'all', []],
    ['SELECT MOD(ROWNUM, 2) g, ROWNUM r FROM dual CONNECT BY LEVEL <= 2 ORDER BY 1, 2;', 'all', ['', '         G          R', '---------- ----------', '         0          2', '', '', '         1          1', '', '']],
    ['BREAK ON ROW SKIP 1', 'all', []],
    ['SET PAGESIZE 5', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 2;', 'all', ['', '         R', '----------', '         1', '', '', '         R', '----------', '         2', '']],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 3;', 'all', ['', '         R', '----------', '         1', '', '', '         R', '----------', '         2', '', '', '         R', '----------', '         3', '']],
    ['BREAK ON ROW SKIP 2', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 2;', 'all', ['', '         R', '----------', '         1', '', '', '         R', '----------', '', '         2']],
    ['BREAK ON REPORT SKIP 2', 'all', []],
    ['COMPUTE SUM OF r ON REPORT', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 2;', 'all', ['', '         R', '----------', '         1', '         2', '', '         R', '----------', '----------', '         3']],
    ['SET PAGESIZE 14', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 2;', 'all', ['', '         R', '----------', '         1', '         2', '----------', '         3', '', '']],
    ['CLEAR COMPUTES', 'all', []],
    ['CLEAR BREAKS', 'all', []],
    ['SET PAGESIZE 4', 'all', []],
    ['SET LINESIZE 30', 'all', []],
    ["SELECT RPAD('a', 20, 'a') c1, RPAD('b', 20, 'b') c2 FROM dual CONNECT BY LEVEL <= 2;", 'all', ['', 'C1', '-'.repeat(20), 'C2', '-'.repeat(20), 'aaaaaaaaaaaaaaaaaaaa', '', 'C1', '-'.repeat(20), 'C2', '-'.repeat(20), 'bbbbbbbbbbbbbbbbbbbb', '', 'C1', '-'.repeat(20), 'C2', '-'.repeat(20), '', '', 'C1', '-'.repeat(20), 'C2', '-'.repeat(20), 'aaaaaaaaaaaaaaaaaaaa', '', 'C1', '-'.repeat(20), 'C2', '-'.repeat(20), 'bbbbbbbbbbbbbbbbbbbb', '', 'C1', '-'.repeat(20), 'C2', '-'.repeat(20), '']],
    ['SET PAGESIZE 6', 'all', []],
    ["SELECT RPAD('a', 20, 'a') c1, RPAD('b', 20, 'b') c2 FROM dual CONNECT BY LEVEL <= 2;", 'all', ['', 'C1', '-'.repeat(20), 'C2', '-'.repeat(20), 'aaaaaaaaaaaaaaaaaaaa', '', 'C1', '-'.repeat(20), 'C2', '-'.repeat(20), 'bbbbbbbbbbbbbbbbbbbb', '', 'C1', '-'.repeat(20), 'C2', '-'.repeat(20), '', '', 'C1', '-'.repeat(20), 'C2', '-'.repeat(20), 'aaaaaaaaaaaaaaaaaaaa', '', 'C1', '-'.repeat(20), 'C2', '-'.repeat(20), 'bbbbbbbbbbbbbbbbbbbb', '', 'C1', '-'.repeat(20), 'C2', '-'.repeat(20), '']],
    ['SET LINESIZE 80', 'all', []],
    ['BREAK ON g SKIP 1', 'all', []],
    ['SET PAGESIZE 6', 'all', []],
    ['SELECT MOD(ROWNUM, 2) g, ROWNUM r FROM dual CONNECT BY LEVEL <= 6 ORDER BY 1, 2;', 'all', ['', '         G          R', '---------- ----------', '         0          2', ' '.repeat(20) + '4', ' '.repeat(20) + '6', '', '         G          R', '---------- ----------', '', '         1          1', ' '.repeat(20) + '3', '', '         G          R', '---------- ----------', '         1          5', '']],
  ] },
  { name: 't20e', cases: [
    ['SET NEWPAGE NONE', 'all', []],
    ['SET PAGESIZE 2', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 3;', 'all', ['         R', '----------', '         1', '         R', '----------', '         2', '         R', '----------', '         3']],
    ['SET PAGESIZE 3', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 3;', 'all', ['         R', '----------', '         1', '         R', '----------', '         2', '         R', '----------', '         3']],
    ['SET NEWPAGE 3', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 2;', 'all', ['', '', '', '         1', '', '', '', '         2']],
    ['SET PAGESIZE 4', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 2;', 'all', ['', '', '', '         1', '', '', '', '         2']],
    ['SET PAGESIZE 2', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 2;', 'all', ['', '', '', '         1', '', '', '', '         2']],
    ['SET NEWPAGE 0', 'all', []],
    ['SET PAGESIZE 3', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 3;', 'all', ['\f         R', '----------', '         1', '\f         R', '----------', '         2', '\f         R', '----------', '         3']],
    ['SET PAGESIZE 2', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 2;', 'all', ['\f         R', '----------', '         1', '\f         R', '----------', '         2']],
    ['SET PAGESIZE 0', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 2;', 'all', ['         1', '         2']],
    ['SET NEWPAGE 1', 'all', []],
    ['SET PAGESIZE 2', 'all', []],
    ['SET HEADING OFF', 'all', []],
    ['SELECT ROWNUM r FROM dual CONNECT BY LEVEL <= 3;', 'all', ['', '         1', '', '         2', '', '         3']],
    ['SET HEADING ON', 'all', []],
    ['SET PAGESIZE 14', 'all', []],
    ['SHOW NEWPAGE', 'all', ['newpage 1']],
    ['SET NEWPAGE -1', 'all', ['SP2-0267: newpage option -1 out of range (0 through 999)']],
    ['SET NEWPAGE', 'all', []],
    ['SET NEWPAGE none', 'all', []],
    ['SHOW NEWPAGE', 'all', ['newpage NONE']],
    ['SET NEWPAGE 1', 'all', []],
  ] },
  { name: 't20f', cases: [
    ['SET NEWPAGE 5', 'all', []],
    ['SET NEWPAGE', 'all', []],
    ['SHOW NEWPAGE', 'all', ['newpage 0']],
    ['SET NEWPAGE 5', 'all', []],
    ['SET NEWPAGE 1.5', 'all', ['SP2-0158: unknown SET newpage option "1.5"', 'Usage: SET NEWP[AGE] { 1 | n | NONE }']],
    ['SHOW NEWPAGE', 'all', ['newpage 5']],
    ['SET NEWPAGE abc', 'all', ['SP2-0158: unknown SET newpage option "abc"', 'Usage: SET NEWP[AGE] { 1 | n | NONE }']],
    ['SET NEWPA 4', 'all', []],
    ['SHOW NEWPAGE', 'all', ['newpage 4']],
    ['SET NEW 4', 'all', ['SP2-0158: unknown SET option "NEW"']],
    ['SET NEWPAGE NO', 'all', ['SP2-0158: unknown SET newpage option "NO"', 'Usage: SET NEWP[AGE] { 1 | n | NONE }']],
    ['SHOW NEWPAGE', 'all', ['newpage 4']],
    ['SET NEWPAGE +3', 'all', []],
    ['SHOW NEWPAGE', 'all', ['newpage 3']],
  ] },
  { name: 't20g', cases: [
    ['BREAK ON g', 'all', []],
    ['COMPUTE SUM OF g r ON g', 'all', []],
    ['SELECT MOD(ROWNUM, 2) + 1 g, ROWNUM r FROM dual CONNECT BY LEVEL <= 4 ORDER BY 1, 2;', 'all', ['', '         G          R', '---------- ----------', '         1          2', ' '.repeat(20) + '4', '---------- ----------', '         2          6', '         2          1', ' '.repeat(20) + '3', '---------- ----------', '         4          4']],
    ['CLEAR COMPUTES', 'all', []],
    ['CLEAR BREAKS', 'all', []],
    ['BREAK ON REPORT', 'all', []],
    ['COMPUTE SUM OF g r ON REPORT', 'all', []],
    ['SELECT MOD(ROWNUM, 2) + 1 g, ROWNUM r FROM dual CONNECT BY LEVEL <= 4 ORDER BY 1, 2;', 'all', ['', '         G          R', '---------- ----------', '         1          2', '         1          4', '         2          1', '         2          3', '---------- ----------', '         6         10']],
  ] },
];

describe('SQL*Plus cuts a result set into pages as Oracle 19c does', () => {
  const printed = new Map<string, string[][]>();

  beforeAll(() => {
    resetAllOracleInstances();
    const server = new LinuxServer('linux-server', 'db', 100, 100);
    for (const capture of CAPTURES) {
      const shell = SqlPlusSubShell.create(server, ['-s', 'system/oracle']).subShell;
      shell.processLine('SET FEEDBACK OFF');
      printed.set(capture.name, capture.cases.map(([statement]) => shell.processLine(statement).output.map(line => line.trimEnd())));
      shell.dispose();
    }
  });

  for (const capture of CAPTURES) {
    capture.cases.forEach(([statement, compared, expected], index) => {
      it(`${capture.name} ${index + 1}. ${statement}`, () => {
        const lines = printed.get(capture.name)![index];
        expect(compared === 'head' ? lines.slice(0, expected.length) : lines).toEqual(expected);
      });
    });
  }
});
