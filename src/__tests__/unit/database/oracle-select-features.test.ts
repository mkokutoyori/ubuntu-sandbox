/**
 * SELECT features against Oracle Database Free 23.26.4 (docker), b164/b165/b166 batteries: CONNECT BY over a row that is its own ancestor is ORA-01436 (printed as ERROR: ... no rows selected, the simulator
 * answered 51 000 rows) and a hierarchical query no longer corrupts the stored rows (a join run afterwards lost the joined columns); op ANY/SOME/ALL (subquery or list) and (a, b) IN (subquery or tuples) exist
 * (ORA-00907 before) with ORA-00947/00913 on a width mismatch, caret under SELECT; UNPIVOT returns every row of the first measure before the second; ORA-01722 on a column names it ("... to a number: V") with the
 * caret under the function.
 * Discrimination (git stash -- src/database): 12 of 14 cases fail before; the witnesses pass either way: a plain hierarchy and IN with a single column.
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

const CAPTION = 'ERROR at line 1:';
const refusal = (statement: string, caret: number, message: string) => `${statement}\n${' '.repeat(caret)}*\n${CAPTION}\n${message}`;
const EMP = [
  'CREATE TABLE z_e (id NUMBER, dept NUMBER, sal NUMBER, mgr NUMBER, nm VARCHAR2(10));',
  "INSERT INTO z_e VALUES (1, 10, 100, NULL, 'a');",
  "INSERT INTO z_e VALUES (2, 10, 200, 1, 'b');",
  "INSERT INTO z_e VALUES (3, 20, 300, 1, 'c');",
  "INSERT INTO z_e VALUES (4, 20, 300, 3, 'd');",
  "INSERT INTO z_e VALUES (5, 30, NULL, 3, 'e');",
];
const ids = (text: string): string => flat(text).replace(/^.*?ID --+ /, '').replace(/ ?\d+ rows? selected\.?.*$/, '').trim();

describe('hierarchical queries', () => {
  it('WITNESS: a plain hierarchy', async () => {
    const out = await sql(...EMP, 'SELECT level, id FROM z_e START WITH mgr IS NULL CONNECT BY PRIOR id = mgr ORDER SIBLINGS BY id;');
    expect(flat(out)).toContain('LEVEL ID');
    expect(out).not.toContain('ORA-');
  });
  it('a loop in the data is ORA-01436, printed without the statement', async () => {
    const out = await sql(...EMP, 'select id from z_e connect by prior id = id;');
    expect(out).toContain('\nERROR:\nORA-01436: CONNECT BY loop in user data\n\nno rows selected\n');
  });
  it('a hierarchical query does not corrupt the rows of a later join', async () => {
    const out = await sql(...EMP, 'select level, id from z_e start with mgr is null connect by prior id = mgr;', 'select e.id, m.nm from z_e e left join z_e m on m.id = e.mgr order by e.id;');
    expect(flat(out)).toMatch(/ID NM [- ]+ 1 2 a 3 a 4 c 5 c/);
  });
});

describe('quantified comparisons and row values', () => {
  it('WITNESS: IN with a single column', async () => {
    expect(ids(await sql(...EMP, 'select id from z_e where dept in (select dept from z_e where id = 2) order by id;'))).toBe('1 2');
  });
  it.each([
    ['select id from z_e where sal > all (select sal from z_e where dept = 10) order by id', '3 4'],
    ['select id from z_e where sal > any (select sal from z_e where dept = 10) order by id', '2 3 4'],
    ['select id from z_e where sal = some (select sal from z_e where dept = 20) order by id', '3 4'],
    ['select id from z_e where sal > all (select sal from z_e where 1 = 0) order by id', '1 2 3 4 5'],
    ['select id from z_e where sal > all (100, 150) order by id', '2 3 4'],
    ['select id from z_e where (dept, sal) in (select dept, max(sal) from z_e group by dept) order by id', '2 3 4'],
    ['select id from z_e where (dept, mgr) in ((10, 1), (20, 3)) order by id', '2 4'],
  ])('%s', async (statement, expected) => {
    expect(ids(await sql(...EMP, `${statement};`))).toBe(expected);
  });
  it('a width mismatch points at SELECT', async () => {
    const few = 'select id from z_e where (dept, sal) in (select dept from z_e) order by id';
    const many = 'select id from z_e where sal > all (select sal, id from z_e)';
    const out = await sql(...EMP, `${few};`, `${many};`);
    expect(out).toContain(refusal(few, 41, 'ORA-00947: not enough values'));
    expect(out).toContain(refusal(many, 36, 'ORA-00913: too many values'));
  });
});

describe('UNPIVOT and conversions', () => {
  it('UNPIVOT returns the first measure for every row, then the second', async () => {
    const out = await sql('SET PAGESIZE 100 LINESIZE 150', ...EMP, 'select id, k, v from z_e unpivot (v for k in (sal, mgr));');
    expect(flat(out)).toContain('1 SAL 100 2 SAL 200 3 SAL 300 4 SAL 300 2 MGR 1 3 MGR 1 4 MGR 3 5 MGR 3');
  });
  it('ORA-01722 on a column names it and points at the function', async () => {
    const statement = 'select to_number(v) from z_t';
    const out = await sql('CREATE TABLE z_t (v VARCHAR2(5));', "INSERT INTO z_t VALUES ('a');", `${statement};`);
    expect(out).toContain(refusal(statement, 7, "ORA-01722: unable to convert string value containing 'a' to a number: V\nORA-03302: (ORA-01722 details) invalid string value: a"));
  });
});
