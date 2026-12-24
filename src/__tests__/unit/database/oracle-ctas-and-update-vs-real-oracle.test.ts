/**
 * CREATE TABLE AS SELECT and UPDATE ... SET (a, b) = (subquery) against Oracle Database Free 23.26.4 (docker), a 55-statement DML battery: CTAS over two columns of the same name is ORA-00957 (duplicate column name), over an unnamed expression
 * (`select id+1`) ORA-00998 (must name this expression with a column alias), and a column of the select list that is a plain column or carries an alias is fine; `UPDATE t SET (n, q) = (SELECT 'upd', 7 FROM dual)` assigns both columns from one subquery
 * (it was a syntax error here, ORA-00921).
 * Discrimination (git stash -- src/database): 3 of 5 cases fail before; the witnesses pass either way: an aliased expression, and a plain column.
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
const SOURCE = ['CREATE TABLE z_s (id NUMBER, n VARCHAR2(10), q NUMBER);', "INSERT INTO z_s VALUES (1, 'a', 10);", "INSERT INTO z_s VALUES (2, 'b', 20);", 'COMMIT;'];

describe('CTAS and multi-column UPDATE', () => {
  it('WITNESS: a plain column and an aliased expression', async () => {
    expect(await sql(...SOURCE, 'CREATE TABLE z_c AS SELECT id, id + 1 nxt FROM z_s;')).toContain('Table created.');
  });
  it('two columns of the same name are ORA-00957', async () => {
    expect(await sql(...SOURCE, 'CREATE TABLE z_c AS SELECT id, id FROM z_s;')).toContain('ORA-00957: duplicate column name');
  });
  it('an unnamed expression is ORA-00998', async () => {
    expect(flat(await sql(...SOURCE, 'CREATE TABLE z_c AS SELECT id + 1 FROM z_s;'))).toContain('ORA-00998: must name this expression with a column alias');
  });
  it('a column list on the table names the expression', async () => {
    expect(await sql(...SOURCE, 'CREATE TABLE z_c (nxt) AS SELECT id + 1 FROM z_s;')).toContain('Table created.');
  });
  it('SET (n, q) = (subquery) assigns both columns', async () => {
    const out = flat(await sql(...SOURCE, "UPDATE z_s SET (n, q) = (SELECT 'upd', 7 FROM dual) WHERE id = 2;", 'SELECT id, n, q FROM z_s ORDER BY id;'));
    expect(out).toContain('1 a 10 2 upd 7');
  });
});
