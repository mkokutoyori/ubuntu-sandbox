/**
 * DML statements against Oracle Database Free 23.26.4 (docker), b163 battery: a DELETE or UPDATE sees its table name or alias in its WHERE and its correlated subqueries (the simulator answered
 * ORA-00904 "A"."ID"); a repeated column in INSERT or SET is ORA-00957 (caret under the first INSERT column, under the second SET column); a tuple assignment fed by a subquery of the wrong width is ORA-00947
 * / ORA-00913 with the caret under SELECT; ORA-00947 of INSERT ... VALUES points at VALUES.
 * Discrimination (git stash -- src/database): 7 of 7 cases fail before (the correlated subquery qualified by the bare table name failed as well); there is no witness, the lab is the one of the date and view probes.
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
const SETUP = ['CREATE TABLE z_a (id NUMBER PRIMARY KEY, v VARCHAR2(10), n NUMBER);', 'CREATE TABLE z_b (id NUMBER, v VARCHAR2(10));', "INSERT INTO z_a VALUES (1, 'a', 1);", "INSERT INTO z_a VALUES (2, 'b', 2);", "INSERT INTO z_b VALUES (1, 'x');"];

describe('DML statements', () => {
  it('DELETE with a correlated subquery qualified by the table name', async () => {
    const out = await sql(...SETUP, 'DELETE FROM z_a WHERE EXISTS (SELECT 1 FROM z_b WHERE z_b.id = z_a.id);');
    expect(out).toContain('1 row deleted.');
  });
  it('DELETE with an alias and a correlated subquery', async () => {
    const out = await sql(...SETUP, 'DELETE FROM z_a a WHERE EXISTS (SELECT 1 FROM z_b b WHERE b.id = a.id);', 'SELECT count(*) FROM z_a;');
    expect(out).toContain('1 row deleted.');
    expect(out).not.toContain('ORA-');
  });
  it('UPDATE with an alias and a correlated subquery', async () => {
    const out = await sql(...SETUP, "UPDATE z_a a SET v = (SELECT v FROM z_b b WHERE b.id = a.id) WHERE a.id = 1;", 'SELECT v FROM z_a WHERE id = 1;');
    expect(out).toContain('1 row updated.');
    expect(flat(out)).toContain('V ---------- x');
  });
  it('a repeated INSERT column', async () => {
    const statement = 'insert into z_b(id, id) values (1, 2)';
    expect(await sql(...SETUP, `${statement};`)).toContain(refusal(statement, 16, 'ORA-00957: duplicate column name'));
  });
  it('a repeated SET column', async () => {
    const statement = "update z_a set v = 'x', v = 'y'";
    expect(await sql(...SETUP, `${statement};`)).toContain(refusal(statement, 24, 'ORA-00957: duplicate column name'));
  });
  it('a tuple assignment with too few columns', async () => {
    const statement = "update z_a set (v, n) = (select 'q' from dual)";
    expect(await sql(...SETUP, `${statement};`)).toContain(refusal(statement, 25, 'ORA-00947: not enough values'));
  });
  it('INSERT VALUES with too few values', async () => {
    const statement = 'insert into z_b(id, v) values (1)';
    expect(await sql(...SETUP, `${statement};`)).toContain(refusal(statement, 23, 'ORA-00947: not enough values'));
  });
});
