/**
 * SELECT and DML against Oracle Database Free 23.26.4 (docker): the type of a character expression was VARCHAR2(4000) whatever the expression, so CREATE TABLE AS SELECT and views carried the wrong
 * DATA_LENGTH and SQL*Plus sized the column from the data (46 expressions measured: UPPER keeps the length, SUBSTR/LPAD/TRANSLATE multiply by 4 bytes per character on a column, || adds, NVL/COALESCE/CASE/DECODE take
 * the widest branch, TO_CHAR(number) 40, a number format its length + 1, a date format the sum of its elements (MON 12), USER 128, SYS_CONTEXT 256, literals CHAR(n)); LENGTH/INSTR/ASCII are NUMBER.
 * The statistical aggregates CORR, COVAR_POP/SAMP, REGR_*, STDDEV_POP/SAMP, VAR_POP/SAMP, APPROX_COUNT_DISTINCT, STATS_MODE, PERCENTILE_CONT/DISC were ORA-00904. MERGE accepted neither `UPDATE ... WHERE`, `DELETE WHERE`,
 * an INSERT without column list nor `INSERT ... WHERE`, and updated a target row twice instead of ORA-30926. `FROM t SAMPLE (n) [SEED (s)]` was a syntax error (ORA-30562 outside [0.000001,100)).
 * Not closed (TODO.md): a literal-only expression is folded by Oracle (RTRIM('xx  ') is 2 wide), a result wider than LINESIZE wraps its columns, MIN/MAX/LISTAGG OVER (), the header of a column narrower than its title is cut.
 * Discrimination (git stash -- src/database): 13 of 13 cases fail before (the first, UPPER of a column, was VARCHAR2(4000) too, so it is a measurement of the lab, not a witness).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';

let server: LinuxServer;

beforeEach(() => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');
const LAB = ['CREATE TABLE e (id NUMBER, nm VARCHAR2(10), sal NUMBER, dept NUMBER, hd DATE);'];
const LENGTHS = (select: string) => sql(...LAB, `CREATE TABLE m AS SELECT ${select} FROM e;`, "SELECT column_name || ' ' || data_type || '(' || data_length || ')' FROM user_tab_columns WHERE table_name = 'M' ORDER BY column_id;");

describe('character expression types', () => {
  it('witness: UPPER keeps the length of its column', async () => {
    expect(await LENGTHS('upper(nm) c1')).toContain('C1 VARCHAR2(10)');
  });
  it('SUBSTR, LPAD and RPAD count 4 bytes per character', async () => {
    const out = await LENGTHS("substr(nm,2,3) c1, substr(nm,2) c2, lpad(nm,20) c3, rpad(nm,3) c4");
    for (const expected of ['C1 VARCHAR2(12)', 'C2 VARCHAR2(36)', 'C3 VARCHAR2(80)', 'C4 VARCHAR2(12)']) expect(out).toContain(expected);
  });
  it('concatenation adds, NVL and CASE take the widest, REPLACE doubles', async () => {
    const out = await LENGTHS("nm||'abc' c1, nm||nm c2, nvl(nm,'zzzzzzzzzzzzzz') c3, case when dept=1 then 'a' else nm end c4, replace(nm,'a','bb') c5, decode(dept,10,'ten','twenty') c6");
    for (const expected of ['C1 VARCHAR2(13)', 'C2 VARCHAR2(20)', 'C3 VARCHAR2(14)', 'C4 VARCHAR2(10)', 'C5 VARCHAR2(20)', 'C6 VARCHAR2(6)']) expect(out).toContain(expected);
  });
  it('TO_CHAR sizes follow the argument and the format', async () => {
    const out = await LENGTHS("to_char(sal) c1, to_char(sal,'999.99') c2, to_char(hd) c3, to_char(hd,'YYYY') c4, to_char(sysdate,'DD-MON-YYYY') c5");
    for (const expected of ['C1 VARCHAR2(40)', 'C2 VARCHAR2(7)', 'C3 VARCHAR2(18)', 'C4 VARCHAR2(4)', 'C5 VARCHAR2(20)']) expect(out).toContain(expected);
  });
  it('literals are CHAR, functions of the session have their own size, LENGTH is a NUMBER', async () => {
    const out = await LENGTHS("'abc' c1, upper('abc') c2, user c3, sys_context('userenv','db_name') c4, length(nm) c5, cast(nm as varchar2(30)) c6");
    for (const expected of ['C1 CHAR(3)', 'C2 CHAR(3)', 'C3 VARCHAR2(128)', 'C4 VARCHAR2(256)', 'C5 NUMBER(22)', 'C6 VARCHAR2(30)']) expect(out).toContain(expected);
  });
});

describe('statistical aggregates', () => {
  const DATA = [...LAB, 'INSERT INTO e (id, sal, dept) VALUES (1, 10, 1);', 'INSERT INTO e (id, sal, dept) VALUES (2, 20, 1);', 'INSERT INTO e (id, sal, dept) VALUES (3, 40, 2);'];
  it('population and sample statistics', async () => {
    const out = flat(await sql(...DATA, 'SELECT var_pop(sal), var_samp(sal), stddev_pop(sal), stddev_samp(sal) FROM e;'));
    expect(out).toContain('155.555556 233.333333 12.4721913 15.2752523');
  });
  it('covariance, correlation and regression', async () => {
    const out = flat(await sql(...DATA, 'SELECT covar_pop(sal,id), corr(sal,id), regr_slope(sal,id), regr_intercept(sal,id), regr_count(sal,id) FROM e;'));
    expect(out).toContain('10 .981980506 15 -6.6666667 3');
  });
  it('APPROX_COUNT_DISTINCT and STATS_MODE', async () => {
    expect(flat(await sql(...DATA, 'SELECT approx_count_distinct(dept), stats_mode(dept) FROM e;'))).toMatch(/2 1\b/);
  });
  it('percentiles', async () => {
    expect(flat(await sql(...DATA, 'SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY sal), percentile_disc(0.5) WITHIN GROUP (ORDER BY sal) FROM e;'))).toContain('20 20');
  });
});

describe('MERGE and SAMPLE', () => {
  const ROWS = ['CREATE TABLE t (id NUMBER PRIMARY KEY, nm VARCHAR2(10), sal NUMBER);', "INSERT INTO t VALUES (1, 'a', 1);", "INSERT INTO t VALUES (2, 'b', 2);", 'COMMIT;'];
  it('DELETE WHERE removes the updated row and counts it', async () => {
    const out = await sql(...ROWS, 'SET FEEDBACK ON', "MERGE INTO t USING (SELECT 2 id, 'bb' nm FROM dual) s ON (t.id = s.id) WHEN MATCHED THEN UPDATE SET t.nm = s.nm DELETE WHERE t.nm = 'bb';", 'SELECT COUNT(*) FROM t;');
    expect(out).toContain('1 row merged.');
    expect(flat(out)).toContain('COUNT(*) ---------- 1');
  });
  it('UPDATE ... WHERE false leaves the row and INSERT without column list takes the table order', async () => {
    const out = flat(await sql(...ROWS, "MERGE INTO t USING (SELECT 5 id, 'n' nm FROM dual) s ON (t.id = s.id) WHEN MATCHED THEN UPDATE SET t.nm = s.nm WHERE 1 = 0 WHEN NOT MATCHED THEN INSERT VALUES (s.id, s.nm, 9) WHERE s.id > 4;", 'SELECT id, nm, sal FROM t WHERE id = 5;'));
    expect(out).toContain('5 n 9');
  });
  it('a target row matched twice is ORA-30926', async () => {
    expect(await sql(...ROWS, "MERGE INTO t USING (SELECT 1 id FROM dual UNION ALL SELECT 1 FROM dual) s ON (t.id = s.id) WHEN MATCHED THEN UPDATE SET t.nm = 'z';")).toContain('ORA-30926: unable to get a stable set of rows in the source tables');
  });
  it('SAMPLE with a seed is repeatable and its percent is bounded', async () => {
    const out = await sql(...ROWS, 'SELECT COUNT(*) FROM t SAMPLE (50) SEED (1);', 'SELECT COUNT(*) FROM t SAMPLE (50) SEED (1);');
    const counts = [...out.matchAll(/^\s+(\d+)$/gm)].map(m => m[1]);
    expect(counts).toHaveLength(2);
    expect(counts[0]).toBe(counts[1]);
    expect(await sql(...ROWS, 'SELECT COUNT(*) FROM t SAMPLE (100);')).toContain('ORA-30562: SAMPLE percentage must be in the range [0.000001,100)');
  });
});
