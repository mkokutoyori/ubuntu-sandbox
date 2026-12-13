/**
 * DML through views against Oracle Database Free 23.26.4 (docker), b153-b156 batteries: a join view accepts UPDATE (of the columns of one base table, ORA-01776 for two), DELETE (from the first key-preserved
 * table, ORA-01752 when none is) and INSERT (ORA-01776 across tables, ORA-01779 for a non key-preserved table); the simulator answered ORA-01732 to all of them. DBA_UPDATABLE_COLUMNS says YES only for the
 * columns of key-preserved tables. A view over ROWNUM is not updatable (ORA-01732) and the ORA-01732/ORA-01733 carets sit under the table, the SET column or column 1 for an INSERT.
 * Discrimination (git stash -- src/database): 12 of 13 cases fail before; the witness (UPDATE through a plain single-table view, ORA-01733 for INSERT into a GROUP BY view) passes either way.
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

const SETUP = [
  'CREATE TABLE z_d (id NUMBER PRIMARY KEY, name VARCHAR2(10), dno NUMBER);',
  'CREATE TABLE z_e (id NUMBER PRIMARY KEY, d_name VARCHAR2(10));',
  'CREATE TABLE z_f (id NUMBER PRIMARY KEY, other VARCHAR2(10));',
  "INSERT INTO z_d VALUES (1, 'a', 10);",
  "INSERT INTO z_d VALUES (2, 'b', 10);",
  "INSERT INTO z_e VALUES (10, 'ten');",
  "INSERT INTO z_f VALUES (1, 'o1');",
  'CREATE VIEW z_j AS SELECT d.id, d.name, d.dno, e.d_name FROM z_d d JOIN z_e e ON e.id = d.dno;',
  'CREATE VIEW z_k AS SELECT d.id, d.name, f.other FROM z_d d JOIN z_f f ON f.id = d.id;',
];
const CAPTION = 'ERROR at line 1:';
const refusal = (statement: string, caret: number, message: string) => `${statement}\n${' '.repeat(caret)}*\n${CAPTION}\n${message}`;

describe('DML through views', () => {
  it('WITNESS: UPDATE through a single-table view, ORA-01733 for INSERT into a GROUP BY view', async () => {
    const out = await sql('CREATE TABLE z_s (id NUMBER, c NUMBER);', "INSERT INTO z_s VALUES (1, 1);", 'CREATE VIEW z_sv AS SELECT id, c FROM z_s;', 'UPDATE z_sv SET c = 5;', 'CREATE VIEW z_gv AS SELECT id, COUNT(*) n FROM z_s GROUP BY id;', 'insert into z_gv values (1, 1);');
    expect(out).toContain('1 row updated.');
    expect(out).toContain(refusal('insert into z_gv values (1, 1)', 0, 'ORA-01733: virtual column not allowed here'));
  });
  it('UPDATE of a column of the key-preserved table, ORA-01779 for the other table (measured on 19c 19.9)', async () => {
    const out = await sql(...SETUP, "UPDATE z_j SET name = 'zz' WHERE id = 1;", "UPDATE z_j SET d_name = 'yy' WHERE id = 1;", 'SELECT name FROM z_d WHERE id = 1;', 'SELECT d_name FROM z_e;');
    expect(out.match(/1 row updated\./g)?.length).toBe(1);
    expect(out).toContain('ORA-01779: cannot modify a column which maps to a non key-preserved table');
    expect(flat(out)).toContain('NAME ---------- zz');
    expect(flat(out)).toContain('D_NAME ---------- ten');
  });
  it('UPDATE spanning two base tables is ORA-01776 with the caret under the foreign column', async () => {
    const statement = "update z_j set name='n', d_name='yy' where id=1";
    expect(await sql(...SETUP, `${statement};`)).toContain(refusal(statement, 25, 'ORA-01776: cannot modify more than one base table through a join view'));
  });
  it('DELETE removes the rows of the key-preserved table only', async () => {
    const out = await sql(...SETUP, 'DELETE FROM z_j WHERE id = 1;', 'SELECT count(*) FROM z_d;', 'SELECT count(*) FROM z_e;');
    expect(out).toContain('1 row deleted.');
    expect(flat(out)).toContain('COUNT(*) ---------- 1 COUNT(*) ---------- 1');
  });
  it('DELETE with two key-preserved tables removes from the first', async () => {
    const out = await sql(...SETUP, 'DELETE FROM z_k;', 'SELECT count(*) FROM z_d;', 'SELECT count(*) FROM z_f;');
    expect(flat(out)).toContain('COUNT(*) ---------- 1 COUNT(*) ---------- 1');
  });
  it('DELETE with no key-preserved table is ORA-01752', async () => {
    const statement = 'delete from z_nm';
    const out = await sql('CREATE TABLE z_n (id NUMBER, v NUMBER);', 'CREATE TABLE z_m (id NUMBER, w NUMBER);', 'INSERT INTO z_n VALUES (1, 1);', 'INSERT INTO z_m VALUES (1, 2);', 'CREATE VIEW z_nm AS SELECT n.id, n.v, m.w FROM z_n n JOIN z_m m ON m.id = n.id;', `${statement};`);
    expect(out).toContain(refusal(statement, 12, 'ORA-01752: cannot delete from view without exactly one key-preserved table'));
  });
  it('INSERT into the key-preserved table, ORA-01779 for the other one', async () => {
    const out = await sql(...SETUP, "INSERT INTO z_j(id, name, dno) VALUES (7, 'g', 10);", "insert into z_j(d_name) values ('x');");
    expect(out).toContain('1 row created.');
    expect(out).toContain(refusal("insert into z_j(d_name) values ('x')", 16, 'ORA-01779: cannot modify a column which maps to a non key-preserved table'));
  });
  it('INSERT across tables is ORA-01776', async () => {
    const listed = "insert into z_k(id,other) values (9,'o9')";
    const bare = "insert into z_k values (10,'j','o10')";
    const out = await sql(...SETUP, `${listed};`, `${bare};`);
    expect(out).toContain(refusal(listed, 19, 'ORA-01776: cannot modify more than one base table through a join view'));
    expect(out).toContain(refusal(bare, 0, 'ORA-01776: cannot modify more than one base table through a join view'));
  });
  it('USER_UPDATABLE_COLUMNS follows key preservation', async () => {
    const out = await sql('SET LINESIZE 150 PAGESIZE 100', ...SETUP, "SELECT column_name, updatable, insertable, deletable FROM user_updatable_columns WHERE table_name = 'Z_J' ORDER BY 1;");
    expect(flat(out)).toContain('DNO YES YES YES D_NAME NO NO NO ID YES YES YES NAME YES YES YES');
  });
  it.each([
    ['create view z_r as select id, rownum rn from z_s', 'update z_r set id = 5', 7, 'ORA-01732: data manipulation operation not legal on this view'],
    ['create view z_r as select id, rownum rn from z_s', 'delete from z_r', 12, 'ORA-01732: data manipulation operation not legal on this view'],
    ['create view z_r as select id, rownum rn from z_s', 'insert into z_r values (1, 1)', 12, 'ORA-01732: data manipulation operation not legal on this view'],
    ['create view z_x as select id, (select max(id) from z_s) m from z_s', 'update z_x set m = 5', 15, 'ORA-01733: virtual column not allowed here'],
  ])('%s then %s', async (create, statement, caret, message) => {
    const out = await sql('CREATE TABLE z_s (id NUMBER);', 'INSERT INTO z_s VALUES (1);', `${create};`, `${statement};`);
    expect(out).toContain(refusal(statement, caret, message));
  });
});
