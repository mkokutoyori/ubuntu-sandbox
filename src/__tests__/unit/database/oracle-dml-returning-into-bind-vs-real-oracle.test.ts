/**
 * DML ... RETURNING ... INTO :bind in SQL*Plus against Oracle Database Free 23.26.4 (docker): INSERT, UPDATE and DELETE fill a VARIABLE bind with the column of the one row they touched (PRINT shows it), several rows are
 * ORA-01422, none leaves the bind as it was. The session replaced the :bind of the INTO list by NULL before parsing (ORA-00900 "Expected BIND_VARIABLE"), and the executor never evaluated the clause.
 * Discrimination (git stash -- src/database): 4 of 5 cases fail before; the witness (a plain UPDATE without RETURNING) passes either way.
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
const TABLE = ['CREATE TABLE z_s (id NUMBER, n VARCHAR2(10), q NUMBER);', "INSERT INTO z_s VALUES (1, 'a', 10);", "INSERT INTO z_s VALUES (2, 'b', 20);", 'COMMIT;', 'VARIABLE v NUMBER'];

describe('RETURNING INTO a SQL*Plus bind', () => {
  it('WITNESS: an UPDATE without RETURNING', async () => {
    expect(await sql(...TABLE, 'UPDATE z_s SET q = q + 1 WHERE id = 1;')).toContain('1 row updated.');
  });
  it('UPDATE returns the new value', async () => {
    expect(flat(await sql(...TABLE, 'UPDATE z_s SET q = q + 1 WHERE id = 1 RETURNING q INTO :v;', 'PRINT v'))).toMatch(/V -+ 11/);
  });
  it('DELETE returns the deleted value', async () => {
    expect(flat(await sql(...TABLE, 'DELETE FROM z_s WHERE id = 2 RETURNING id INTO :v;', 'PRINT v'))).toMatch(/V -+ 2/);
  });
  it('INSERT returns the inserted value', async () => {
    expect(flat(await sql(...TABLE, "INSERT INTO z_s VALUES (9, 'nine', 90) RETURNING id INTO :v;", 'PRINT v'))).toMatch(/V -+ 9/);
  });
  it('several rows are ORA-01422', async () => {
    expect(flat(await sql(...TABLE, 'UPDATE z_s SET q = 0 RETURNING q INTO :v;'))).toContain('ORA-01422');
  });
});
