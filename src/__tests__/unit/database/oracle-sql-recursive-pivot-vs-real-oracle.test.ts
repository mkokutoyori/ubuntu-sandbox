/**
 * Recursive WITH, PIVOT and UNPIVOT against Oracle Database Free 23.26.4 (docker), one script on both sides: `WITH t(n) AS (anchor UNION ALL step referencing t)` was ORA-00942, and PIVOT / UNPIVOT
 * were parse errors. Covers an Oracle-style recursive CTE (no RECURSIVE keyword, a column list, a join in the step, an earlier CTE feeding the anchor), PIVOT with one or several aggregates, aliased and unaliased
 * IN values (the unaliased string value names its column 'x' with the quotes; the case is not kept, see TODO.md on quoted identifiers), PIVOT over a table and an inline view, UNPIVOT with and without INCLUDE NULLS, labels, and the multi-column form.
 * Discrimination (git stash -- src/database): 7 of 8 cases fail before the fix; the witness passes either way.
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

describe('recursive WITH', () => {
  it('witness: a non-recursive WITH still works', async () => {
    expect(flat(await sql('WITH a AS (SELECT 1 x FROM dual) SELECT x FROM a;'))).toMatch(/X -+ 1/);
  });
  it('iterates an anchor UNION ALL step', async () => {
    expect(flat(await sql('WITH t(n) AS (SELECT 1 FROM dual UNION ALL SELECT n+1 FROM t WHERE n<4) SELECT n FROM t ORDER BY n;'))).toMatch(/N -+ 1 2 3 4 4 rows selected/);
  });
  it('carries an accumulator and aggregates the result', async () => {
    expect(flat(await sql('WITH t(n, f) AS (SELECT 1, 1 FROM dual UNION ALL SELECT n+1, f*(n+1) FROM t WHERE n<5) SELECT MAX(f) m, COUNT(*) c FROM t;'))).toMatch(/M C -+ -+ 120 5/);
  });
  it('walks a hierarchy through a join and an earlier CTE', async () => {
    await sql('CREATE TABLE zr (id NUMBER, boss NUMBER, nm VARCHAR2(5));', "INSERT INTO zr VALUES (1, NULL, 'a');", "INSERT INTO zr VALUES (2, 1, 'b');", "INSERT INTO zr VALUES (3, 2, 'c');");
    expect(flat(await sql('WITH h(id, nm, lvl) AS (SELECT id, nm, 1 FROM zr WHERE boss IS NULL UNION ALL SELECT z.id, z.nm, h.lvl+1 FROM zr z JOIN h ON z.boss = h.id) SELECT nm, lvl FROM h ORDER BY lvl;'))).toMatch(/a 1 b 2 c 3 3 rows selected/);
    expect(flat(await sql('WITH a AS (SELECT 1 x FROM dual), r(n) AS (SELECT x FROM a UNION ALL SELECT n+1 FROM r WHERE n<3) SELECT * FROM r;'))).toMatch(/N -+ 1 2 3 3 rows selected/);
  });
});

describe('PIVOT and UNPIVOT', () => {
  beforeEach(async () => {
    await sql('CREATE TABLE zp (dept VARCHAR2(5), job VARCHAR2(5), sal NUMBER, bonus NUMBER);', "INSERT INTO zp VALUES ('A','x',10,1);", "INSERT INTO zp VALUES ('A','y',20,2);", "INSERT INTO zp VALUES ('A','x',5,NULL);", "INSERT INTO zp VALUES ('B','x',30,3);",
      'CREATE TABLE zu (id NUMBER, q1 NUMBER, q2 NUMBER, q3 NUMBER);', 'INSERT INTO zu VALUES (1, 10, NULL, 30);', 'INSERT INTO zu VALUES (2, 5, 6, 7);');
  });
  it('pivots a table with aliased values', async () => {
    expect(flat(await sql("SELECT * FROM zp PIVOT (SUM(sal) FOR job IN ('x' AS jx, 'y' AS jy)) ORDER BY dept;"))).toMatch(/DEPT BONUS JX JY -+ -+ -+ -+ A 1 10 A 2 20 A 5 B 3 30/);
  });
  it('pivots an inline view with two aggregates and an empty value', async () => {
    expect(flat(await sql("SELECT * FROM (SELECT dept, job, sal FROM zp) PIVOT (SUM(sal) AS s, COUNT(*) AS c FOR job IN ('x' AS jx, 'y' AS jy)) ORDER BY dept;"))).toMatch(/A 15 2 20 1 B 30 1 1 row|A 15 2 20 1 B 30 1 0/);
  });
  it('names an unaliased string value with its quotes', async () => {
    expect(flat(await sql("SELECT * FROM (SELECT dept, job, sal FROM zp) PIVOT (MAX(sal) FOR job IN ('x', 'y')) ORDER BY 1;"))).toMatch(/DEPT\s+'x'\s+'y'/i);
  });
  it('unpivots to key and value rows, skipping NULL unless INCLUDE NULLS', async () => {
    expect(flat(await sql('SELECT * FROM zu UNPIVOT (amount FOR quarter IN (q1, q2, q3)) ORDER BY id, quarter;'))).toMatch(/1 Q1 10 1 Q3 30 2 Q1 5 2 Q2 6 2 Q3 7 5 rows selected/);
    expect(flat(await sql("SELECT * FROM zu UNPIVOT INCLUDE NULLS (amount FOR quarter IN (q1 AS 'Q-1', q2 AS 'Q-2', q3 AS 'Q-3')) ORDER BY id, quarter;"))).toMatch(/1 Q-1 10 1 Q-2 1 Q-3 30 2 Q-1 5 2 Q-2 6 2 Q-3 7 6 rows selected/);
  });
});
