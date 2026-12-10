/*
 * Probe - the SQL*Plus layout of a result set, measured on Oracle Database 19c Enterprise Edition 19.3.0.0.0 (container `o19c`, image
 * doctorkirk/oracle-19c:19.3, non-CDB ORCL, AL32UTF8, NLS_LANG unset, `sqlplus -s` with SET TAB OFF). Every expected block is the block
 * the captures t19w.out, t20j.out and t20k.out printed between two PROMPT markers for the same statement, trailing blanks removed
 * (TRIMOUT ON).
 * Before the fix, QueryResultRenderer ignored a declared length of 4000 or more and sized such a column on its data, so LPAD(v4, n),
 * REGEXP_REPLACE, DUMP and JSON_OBJECT took a few characters where 19c takes the whole LINESIZE and pushes the next column to its own
 * line; an INTERVAL column was sized on its literal text and printed '1-2 YEAR TO MONTH' where 19c prints '+0012-03' in 75 characters;
 * a RAW expression was sized on its data; no record separator followed a record that the column groups had wrapped; SET RECSEP
 * accepted only WRAP, EACH and OFF where 19c reads WR[APPED] and EA[CH]; the interval literal INTERVAL '12-3' YEAR(4) TO MONTH raised
 * ORA-00907; CHR of a column, LENGTHC, BIN_TO_NUM, NUMTODSINTERVAL, NUMTOYMINTERVAL, STANDARD_HASH, USERENV, DBTIMEZONE and
 * SESSIONTIMEZONE were typed VARCHAR2(4000); the difference of two TIMESTAMPs kept the fractional precision of its left operand where
 * 19c takes the larger of the two (9 for a literal, none for TIMESTAMP(0)); the key column of UNPIVOT was a VARCHAR2(4000) where 19c
 * types it VARCHAR2 of its longest label.
 * Discriminated with git stash of src/database: 24 of the 43 cases fall before the fix. Pass either way: the SET statements that
 * print nothing (1, 7, 21, 24, 28, 30, 31, 42), the refusals of W, E and OF (35, 38, 41: the old option list refused them too), SHOW
 * RECSEP after SET RECSEP EA (37: the old code refused EA, but RECSEP was already EACH from case 28) and after SET RECSEP off (43), the
 * WITNESS that the lab is sound (6: V20 and N sized on their declared VARCHAR2(20) and on NUMWIDTH), and the columns whose data is as
 * long as their declared type (13, 14, 15, 16, 19).
 * Not in the probe, recorded in TODO.md: a bind variable is typed by the bucket of its declared length (32, 128, then the whole line,
 * measured in t19t.out), DUMP of a VARCHAR2 writes Typ=96, and a TIMESTAMP(n) column keeps the whole fraction it was given.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { resetAllOracleInstances } from '@/terminal/commands/database';

const SETUP = [
  'SET FEEDBACK OFF',
  'CREATE TABLE w (v1 VARCHAR2(1), v4 VARCHAR2(4), v20 VARCHAR2(20), n NUMBER);',
  "INSERT INTO w VALUES ('a', 'abcd', 'twenty chars exactly', 1);",
  "INSERT INTO w (v1, n) VALUES ('b', -7);",
  'CREATE TABLE wi (k NUMBER, y4 INTERVAL YEAR(4) TO MONTH, d3 INTERVAL DAY(3) TO SECOND(2), d0 INTERVAL DAY TO SECOND(0), ts TIMESTAMP, t3 TIMESTAMP(3), t0 TIMESTAMP(0), tl TIMESTAMP WITH LOCAL TIME ZONE);',
  "INSERT INTO wi VALUES (1, INTERVAL '12-3' YEAR(4) TO MONTH, INTERVAL '5 06:07:08.5' DAY(3) TO SECOND(2), INTERVAL '1 02:03:04' DAY TO SECOND(0), TIMESTAMP '2026-12-03 10:11:12.123456', TIMESTAMP '2026-12-03 10:11:12.123456', TIMESTAMP '2026-12-03 22:11:12.6', TIMESTAMP '2026-12-03 10:11:12');",
  "INSERT INTO wi VALUES (2, INTERVAL '-1-6' YEAR TO MONTH, INTERVAL '-0 00:00:01' DAY TO SECOND, NULL, NULL, NULL, NULL, NULL);",
  'COMMIT;',
];

type Compared = 'all' | 'head';

const CASES: readonly (readonly [statement: string, compared: Compared, expected: readonly string[]])[] = [
  ['SET LINESIZE 80', 'all', []],
  ["SELECT DUMP(v4) FROM w WHERE v1 = 'a';", 'head', ['', 'DUMP(V4)', '-'.repeat(80)]],
  ["SELECT LPAD(v4, n) lp, v1 FROM w WHERE v1 = 'a';", 'all', ['', 'LP', '-'.repeat(80), 'V', '-', 'a', 'a', '']],
  ["SELECT REGEXP_REPLACE(v20, 'a', 'b') rr FROM w WHERE v1 = 'a';", 'all', ['', 'RR', '-'.repeat(80), 'twenty chbrs exbctly']],
  ["SELECT JSON_OBJECT('a' VALUE v4) j FROM w WHERE v1 = 'a';", 'all', ['', 'J', '-'.repeat(80), '{"a":"abcd"}']],
  ["SELECT v20, n FROM w WHERE v1 = 'a';", 'all', ['', 'V20' + ' '.repeat(27) + 'N', '-'.repeat(20) + ' ----------', 'twenty chars exactly          1']],
  ['SET LINESIZE 200', 'all', []],
  ["SELECT LPAD(v4, n) lp, v1 FROM w WHERE v1 = 'a';", 'all', ['', 'LP', '-'.repeat(200), 'V', '-', 'a', 'a', '']],
  ['SELECT y4, d3, d0 FROM wi ORDER BY k;', 'all', ['', 'Y4' + ' '.repeat(74) + 'D3', '-'.repeat(75) + ' ' + '-'.repeat(75), 'D0', '-'.repeat(75), '+0012-03' + ' '.repeat(68) + '+005 06:07:08.50', '+01 02:03:04', '', '-0001-06' + ' '.repeat(68) + '-000 00:00:01.00', '', '']],
  ['SELECT ts - ts tsd FROM wi WHERE k = 1;', 'all', ['', 'TSD', '-'.repeat(75), '+000000000 00:00:00.000000']],
  ['SELECT t3, tl FROM wi WHERE k = 1;', 'all', ['', 'T3' + ' '.repeat(74) + 'TL', '-'.repeat(75) + ' ' + '-'.repeat(75), '03-DEC-26 10.11.12.123 AM' + ' '.repeat(51) + '03-DEC-26 10.11.12.000000 AM']],
  ["SELECT NUMTODSINTERVAL(1, 'DAY') i, NUMTOYMINTERVAL(1, 'YEAR') j FROM dual;", 'all', ['', 'I' + ' '.repeat(75) + 'J', '-'.repeat(75) + ' ' + '-'.repeat(75), '+000000001 00:00:00.000000000' + ' '.repeat(47) + '+000000001-00']],
  ['SELECT SYS_GUID() g FROM dual;', 'head', ['', 'G', '-'.repeat(32)]],
  ["SELECT STANDARD_HASH('a') h FROM dual;", 'all', ['', 'H', '-'.repeat(40), '86F7E437FAA5A7FCE15D1DDCB9EAEAEA377667B8']],
  ["SELECT STANDARD_HASH(v4, 'MD5') h5 FROM w WHERE v1 = 'a';", 'all', ['', 'H5', '-'.repeat(32), 'E2FC714C4727EE9395F324CD2E7F331F']],
  ["SELECT RAWTOHEX(v20) rh FROM w WHERE v1 = 'a';", 'all', ['', 'RH', '-'.repeat(40), '7477656E74792063686172732065786163746C79']],
  ["SELECT CHR(n + 64) c, LENGTHC(v20) lc, BIN_TO_NUM(1, 0) b FROM w WHERE v1 = 'a';", 'all', ['', 'C' + ' '.repeat(12) + 'LC          B', '---- ---------- ----------', 'A' + ' '.repeat(12) + '20          2']],
  ["SELECT USERENV('LANGUAGE') l FROM dual;", 'head', ['', 'L', '-'.repeat(52)]],
  ['SELECT DBTIMEZONE dz FROM dual;', 'head', ['', 'DZ', '------']],
  ['SELECT SESSIONTIMEZONE sz FROM dual;', 'head', ['', 'SZ', '-'.repeat(75)]],
  ['SET LINESIZE 60', 'all', []],
  ['SELECT ts FROM wi WHERE k = 1;', 'all', ['', 'TS', '-'.repeat(60), '03-DEC-26 10.11.12.123456 AM']],
  ['SELECT y4, k FROM wi WHERE k = 1;', 'all', ['', 'Y4', '-'.repeat(60), '         K', '----------', '+0012-03', '         1', '']],
  ['SET LINESIZE 80', 'all', []],
  ["SELECT TIMESTAMP '2024-03-05 10:00:00.123' - TIMESTAMP '2024-03-04 08:30:00' d FROM dual;", 'all', ['', 'D', '-'.repeat(75), '+000000001 01:30:00.123000000']],
  ['SELECT CAST(ts AS TIMESTAMP(0)) - CAST(ts AS TIMESTAMP(0)) d0 FROM wi WHERE k = 1;', 'all', ['', 'D0', '-'.repeat(75), '+000000000 00:00:00']],
  ["SELECT * FROM (SELECT 1 id, 10 q1, 20 q2 FROM dual) UNPIVOT (amount FOR quarter IN (q1 AS 'Q-1', q2 AS 'Q-22'));", 'all', ['', '        ID QUAR     AMOUNT', '---------- ---- ----------', '         1 Q-1          10', '         1 Q-22         20']],
  ['SET RECSEP EACH', 'all', []],
  ["SELECT 'x' a, k FROM wi ORDER BY k;", 'all', ['', 'A          K', '- ----------', 'x          1', '', 'x          2', '']],
  ['SET RECSEPCHAR =', 'all', []],
  ['SET LINESIZE 30', 'all', []],
  ["SELECT RPAD('a', 20, 'a') c1, RPAD('b', 20, 'b') c2 FROM wi ORDER BY k;", 'all', ['', 'C1', '-'.repeat(20), 'C2', '-'.repeat(20), 'aaaaaaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbbbbbb', '='.repeat(30), 'aaaaaaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbbbbbb', '='.repeat(30)]],
  ['SET RECSEP WR', 'all', []],
  ['SHOW RECSEP', 'all', ['recsep WRAP']],
  ['SET RECSEP W', 'all', ['SP2-0158: unknown SET recsep option "W"']],
  ['SET RECSEP EA', 'all', []],
  ['SHOW RECSEP', 'all', ['recsep EACH']],
  ['SET RECSEP E', 'all', ['SP2-0158: unknown SET recsep option "E"']],
  ['SET RECSEP WRAPPED', 'all', []],
  ['SHOW RECSEP', 'all', ['recsep WRAP']],
  ['SET RECSEP OF', 'all', ['SP2-0158: unknown SET recsep option "OF"']],
  ['SET RECSEP off', 'all', []],
  ['SHOW RECSEP', 'all', ['recsep OFF']],
];

describe('SQL*Plus lays a result set out as Oracle 19c does (t19w.out)', () => {
  const printed: string[][] = [];

  beforeAll(() => {
    resetAllOracleInstances();
    const shell = SqlPlusSubShell.create(new LinuxServer('linux-server', 'db', 100, 100), ['system/oracle']).subShell;
    for (const line of SETUP) shell.processLine(line);
    for (const [statement] of CASES) printed.push(shell.processLine(statement).output.map(line => line.trimEnd()));
    shell.dispose();
  });

  CASES.forEach(([statement, compared, expected], index) => {
    it(`${index + 1}. ${statement}`, () => {
      const lines = compared === 'head' ? printed[index].slice(0, expected.length) : printed[index];
      expect(lines).toEqual(expected);
    });
  });
});
