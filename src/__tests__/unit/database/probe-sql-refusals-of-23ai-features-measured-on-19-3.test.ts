/**
 * SQL that 19.3 refuses, replayed from SQL*Plus captures of an Oracle Database 19.3 Enterprise Edition instance.
 * Before the change 29 of the 32 cases fall: TRUE and FALSE were literals, EXCEPT a set operator, GRANT ... ON SCHEMA and JSON a privilege clause and a
 * type, an alias of the SELECT list was visible in GROUP BY and refused inside an ORDER BY expression, a number function accepted a date, and
 * INSERT ... VALUES (Dupond), the missing quotes, created a row holding NULL.
 * Three cases pass either way: SUM of a date and the missing value of an INSERT (non-regression), and the values an INSERT accepts without quotes,
 * the witness that the refusal of a column name does not reach pseudocolumns, sequences, event functions and subqueries.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';

let shell: SqlPlusSubShell;
const run = (sql: string): string[] => shell.processLine(sql).output.map(line => line.trimEnd()).filter(line => line !== '');

beforeAll(() => {
  resetAllOracleInstances();
  shell = SqlPlusSubShell.create(new LinuxServer('linux-server', 'refusals', 100, 100), ['/', 'as', 'sysdba']).subShell;
  run('CREATE TABLE zt (id NUMBER, n VARCHAR2(10), d DATE) TABLESPACE users;');
  run("INSERT INTO zt VALUES (1, 'b', DATE '2026-01-01');");
  run("INSERT INTO zt VALUES (2, 'a', DATE '2026-01-05');");
  run("INSERT INTO zt VALUES (3, 'C', DATE '2026-01-07');");
});

const REFUSED: readonly (readonly [string, number, string])[] = [
  ['SELECT TRUE FROM dual', 7, 'ORA-00904: "TRUE": invalid identifier'],
  ['SELECT CASE WHEN TRUE THEN 1 END FROM dual', 22, 'ORA-00920: invalid relational operator'],
  ['CREATE TABLE zc (id NUMBER, CONSTRAINT c1 CHECK (TRUE)) TABLESPACE users', 53, 'ORA-00920: invalid relational operator'],
  ['CREATE TABLE zc (id NUMBER CHECK (id)) TABLESPACE users', 36, 'ORA-00920: invalid relational operator'],
  ['CREATE TABLE zc (id NUMBER DEFAULT TRUE) TABLESPACE users', 35, 'ORA-00904: "TRUE": invalid identifier'],
  ["SELECT CAST('1' AS JSON) FROM dual", 19, 'ORA-00902: invalid datatype'],
  ['SELECT SUM(d) FROM zt', 11, 'ORA-00932: inconsistent datatypes: expected NUMBER got DATE'],
  ['SELECT CEIL(SYSDATE) FROM dual', 12, 'ORA-00932: inconsistent datatypes: expected NUMBER got DATE'],
  ["SELECT SUM(interval '1' day) FROM dual", 11, 'ORA-00932: inconsistent datatypes: expected NUMBER got INTERVAL DAY TO SECOND'],
  ['SELECT ROUND(SYSDATE, 2) FROM dual', 22, 'ORA-00932: inconsistent datatypes: expected DATE UNIT got NUMBER'],
  ['SELECT MEDIAN(n) FROM zt', 14, 'ORA-30495: The argument should be of numeric or date/datetime type.'],
  ['INSERT INTO zt (id) VALUES (TRUE)', 28, 'ORA-00984: column not allowed here'],
  ['INSERT INTO zt (id, n) VALUES (1, Dupond)', 34, 'ORA-00984: column not allowed here'],
  ['INSERT INTO zt (id, n) VALUES (Un, Dupond)', 35, 'ORA-00984: column not allowed here'],
  ['INSERT INTO zt (id) VALUES (zt.id)', 31, 'ORA-00984: column not allowed here'],
  ["INSERT INTO zt (id, n) VALUES (1, 'a' || foo)", 41, 'ORA-00984: column not allowed here'],
  ['INSERT INTO zt (id) VALUES (ROWNUM)', 28, 'ORA-00976: Specified pseudocolumn or operator not allowed here.'],
  ['INSERT INTO zt (id, nn) VALUES (1, foo)', 35, 'ORA-00984: column not allowed here'],
  ['INSERT INTO zt VALUES (1, foo)', 12, 'ORA-00947: not enough values'],
];

const ANSWERED: readonly (readonly [string, readonly string[]])[] = [
  ['SELECT id, UPPER(n) u FROM zt ORDER BY LOWER(u);', ['2 A', '1 B', '3 C']],
  ['SELECT n u, COUNT(*) c FROM zt GROUP BY n ORDER BY c * 2, UPPER(u);', ['a 1', 'b 1', 'C 1']],
  ['SELECT DISTINCT n u FROM zt ORDER BY UPPER(u);', ['a', 'b', 'C']],
  ['SELECT id u FROM zt ORDER BY CASE WHEN u = 2 THEN 0 ELSE 1 END, u;', ['2', '1', '3']],
  ['SELECT -id id FROM zt ORDER BY id + 0;', ['-3', '-2', '-1']],
  ['SELECT ROW_NUMBER() OVER (ORDER BY id) r FROM zt ORDER BY -r;', ['3', '2', '1']],
  ['SELECT MEDIAN(d) FROM zt;', ['05-JAN-26']],
  ['SELECT ANY_VALUE(n) KEEP (DENSE_RANK LAST ORDER BY id) k FROM zt;', ['C']],
  ['SELECT id except FROM zt WHERE id = 1;', ['1']],
];

describe('statements 19.3 refuses', () => {
  for (const [sql, column, message] of REFUSED) {
    it(sql, () => {
      expect(run(`${sql};`)).toEqual([sql, `${' '.repeat(column)}*`, 'ERROR at line 1:', message]);
    });
  }

  it('an alias of the SELECT list is unknown to GROUP BY and HAVING', () => {
    expect(run('SELECT UPPER(n) u, COUNT(*) FROM zt GROUP BY u;')).toContain('ORA-00904: "U": invalid identifier');
    expect(run('SELECT n, COUNT(*) c FROM zt GROUP BY n HAVING c > 1;')).toContain('ORA-00904: "C": invalid identifier');
    expect(run('SELECT n, COUNT(*) FROM zt GROUP BY ALL;')).toContain('ORA-00936: missing expression');
  });

  it('EXCEPT is not a set operator and a system privilege is not granted on a schema', () => {
    expect(run('SELECT id FROM zt EXCEPT SELECT 1 FROM dual;')).toContain('ORA-00933: SQL command not properly ended');
    expect(run('GRANT SELECT ANY TABLE ON SCHEMA hr TO system;')).toContain('ORA-00990: missing or invalid privilege');
    expect(run('SELECT COUNT(*) FROM dba_schema_privs;')).toContain('ORA-00942: table or view does not exist');
    expect(run('SELECT COUNT(*) FROM dba_sys_privs_all;')).toContain('ORA-00942: table or view does not exist');
  });

  it('WITNESS: no refused INSERT left a row', () => {
    expect(run('SELECT COUNT(*) n FROM zt;').at(-1)?.trim()).toBe('3');
  });
});

describe('statements 19.3 answers', () => {
  for (const [sql, rows] of ANSWERED) {
    it(sql, () => {
      const output = run(sql).filter(line => !/rows? selected/.test(line));
      expect(output.slice(output.findIndex(line => /^[- ]+$/.test(line)) + 1).map(line => line.trim().replace(/\s+/g, ' '))).toEqual(rows);
    });
  }

  it('values an INSERT accepts without quotes: pseudocolumns, sequences and stored functions', () => {
    run('CREATE TABLE zv (id NUMBER, n VARCHAR2(128), d DATE) TABLESPACE users;');
    run('CREATE SEQUENCE zsq;');
    for (const sql of ['INSERT INTO zv (id, n) VALUES (UID, USER);', 'INSERT INTO zv (id, d) VALUES (zsq.NEXTVAL, SYSDATE);', 'INSERT INTO zv (id, d) VALUES (DEFAULT, NULL);', 'INSERT INTO sys.zv (id, n) VALUES (sys.zsq.NEXTVAL, ora_login_user);', 'INSERT INTO zv (id) VALUES ((SELECT MAX(id) FROM zt));']) {
      expect(run(sql)).toEqual(['1 row created.']);
    }
  });
});
