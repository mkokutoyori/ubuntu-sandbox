/**
 * SQL features against Oracle Database Free 23.26.4 (docker), one script on both sides: GROUP BY ROLLUP / CUBE / GROUPING SETS with GROUPING and GROUPING_ID, LISTAGG ... WITHIN GROUP, ORDER SIBLINGS BY,
 * CONNECT_BY_ROOT, SYS_CONNECT_BY_PATH, CONNECT_BY_ISLEAF, WHERE applied after CONNECT BY, multi-table INSERT ALL / FIRST with WHEN / ELSE, and SP2-0552 for an undeclared bind in a statement.
 * Discrimination (git stash -- src/database): 12 of 13 cases fail before the fix (the constructs were parse errors or ignored); the witness passes either way.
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

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nSET FEEDBACK ON\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');

const SETUP = [
  'CREATE TABLE zs1 (dept VARCHAR2(5), job VARCHAR2(5), sal NUMBER);',
  "INSERT INTO zs1 VALUES ('A','x',10);", "INSERT INTO zs1 VALUES ('A','y',20);", "INSERT INTO zs1 VALUES ('B','x',30);",
  'CREATE TABLE zs2 (id NUMBER, boss NUMBER, nm VARCHAR2(5));',
  "INSERT INTO zs2 VALUES (1, NULL, 'a');", "INSERT INTO zs2 VALUES (2, 1, 'c');", "INSERT INTO zs2 VALUES (3, 1, 'b');", "INSERT INTO zs2 VALUES (4, 2, 'd');",
];

describe('aggregation', () => {
  beforeEach(async () => { await sql(...SETUP); });
  it('witness: plain GROUP BY', async () => { expect(flat(await sql('SELECT dept, SUM(sal) s FROM zs1 GROUP BY dept ORDER BY dept;'))).toMatch(/A 30 B 30/); });
  it('ROLLUP adds subtotals and a grand total', async () => {
    expect(flat(await sql('SELECT dept, SUM(sal) s FROM zs1 GROUP BY ROLLUP (dept) ORDER BY dept;'))).toMatch(/A 30 B 30 60/);
  });
  it('CUBE adds every combination', async () => {
    expect(flat(await sql('SELECT dept, job, SUM(sal) s FROM zs1 GROUP BY CUBE (dept, job) ORDER BY dept, job;'))).toContain('4 rows selected'.replace('4', '8'));
  });
  it('GROUPING SETS and GROUPING_ID', async () => {
    const out = flat(await sql('SELECT dept, job, GROUPING(dept) g, GROUPING_ID(dept, job) gi FROM zs1 GROUP BY GROUPING SETS ((dept), (job)) ORDER BY 1, 2;'));
    expect(out).toContain('rows selected');
    expect(out).toMatch(/G GI/);
  });
  it('LISTAGG WITHIN GROUP orders its list', async () => {
    expect(flat(await sql("SELECT LISTAGG(job, ',') WITHIN GROUP (ORDER BY sal DESC) l FROM zs1;"))).toContain('x,y,x');
  });
});

describe('hierarchies', () => {
  beforeEach(async () => { await sql(...SETUP); });
  it('ORDER SIBLINGS BY keeps the tree and sorts each level', async () => {
    expect(flat(await sql('SELECT nm FROM zs2 START WITH boss IS NULL CONNECT BY PRIOR id = boss ORDER SIBLINGS BY nm;'))).toMatch(/a b c d/);
  });
  it('CONNECT_BY_ROOT, SYS_CONNECT_BY_PATH and CONNECT_BY_ISLEAF', async () => {
    const out = flat(await sql("SELECT nm, CONNECT_BY_ROOT nm r, SYS_CONNECT_BY_PATH(nm, '/') p, CONNECT_BY_ISLEAF l FROM zs2 START WITH boss IS NULL CONNECT BY PRIOR id = boss ORDER SIBLINGS BY nm;"));
    expect(out).toContain('/a/c/d');
    expect(out).toMatch(/d a \/a\/c\/d 1/);
  });
  it('applies WHERE after CONNECT BY', async () => {
    expect(flat(await sql("SELECT nm FROM zs2 WHERE nm <> 'a' START WITH boss IS NULL CONNECT BY PRIOR id = boss ORDER SIBLINGS BY nm;"))).toMatch(/b c d 3 rows selected/);
  });
  it('heads LEVEL by the written word', async () => {
    expect(flat(await sql('SELECT LEVEL FROM zs2 START WITH boss IS NULL CONNECT BY PRIOR id = boss;'))).toMatch(/LEVEL -+ 1/);
  });
});

describe('multi-table insert', () => {
  beforeEach(async () => { await sql(...SETUP, 'CREATE TABLE zs3 (id NUMBER);', 'CREATE TABLE zs4 (id NUMBER);'); });
  it('INSERT ALL fills every target for every row', async () => {
    expect(await sql('INSERT ALL INTO zs3 (id) VALUES (id) INTO zs4 (id) VALUES (id * 10) SELECT id FROM zs2;')).toContain('8 rows created.');
    expect(flat(await sql('SELECT COUNT(*) c FROM zs4;'))).toMatch(/C -+ 4/);
  });
  it('WHEN ... ELSE routes each row', async () => {
    await sql('INSERT ALL WHEN id < 2 THEN INTO zs3 (id) VALUES (id) WHEN id < 3 THEN INTO zs4 (id) VALUES (id) ELSE INTO zs3 (id) VALUES (id + 100) SELECT id FROM zs2;');
    expect(flat(await sql('SELECT id FROM zs3 ORDER BY 1;'))).toMatch(/1 103 104/);
  });
  it('INSERT FIRST stops at the first matching WHEN', async () => {
    expect(await sql('INSERT FIRST WHEN id < 3 THEN INTO zs3 (id) VALUES (id) WHEN id < 4 THEN INTO zs4 (id) VALUES (id) SELECT id FROM zs2;')).toContain('3 rows created.');
  });
});

describe('bind variables', () => {
  it('refuses an undeclared bind in a query and in DML', async () => {
    expect(await sql('SELECT :nosuch FROM dual;')).toContain('SP2-0552: Bind variable "NOSUCH" not declared.');
    expect(await sql('INSERT INTO zs1 VALUES (:x, 1, 1);')).toContain('SP2-0552: Bind variable "X" not declared.');
  });
});
