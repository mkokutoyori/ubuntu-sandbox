/**
 * Table statistics against Oracle Database Free 23.26.4 (docker): a table that never held a row has no segment (deferred creation), so DBA_TABLES.BLOCKS is 0 after ANALYZE (the simulator said 5);
 * once it has held a row the figure is the high-water mark and survives a DELETE (1 on Oracle). The exact block count of larger tables is a recorded gap in TODO.md.
 * Discrimination (git stash -- src/database): 1 of 2 cases fails before the fix; the case with a row passes either way (witness: the high-water mark is kept).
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

describe('blocks of an analyzed table', () => {
  it('is 0 while the table never held a row', async () => {
    expect(flat(await sql('CREATE TABLE zb1 (id NUMBER);', 'ANALYZE TABLE zb1 COMPUTE STATISTICS;', "SELECT blocks FROM user_tables WHERE table_name = 'ZB1';"))).toMatch(/BLOCKS -+ 0/);
  });
  it('witness: a table that held a row keeps a non-zero high-water mark after DELETE', async () => {
    const out = flat(await sql('CREATE TABLE zb2 (id NUMBER);', 'INSERT INTO zb2 VALUES (1);', 'DELETE FROM zb2;', 'COMMIT;', 'ANALYZE TABLE zb2 COMPUTE STATISTICS;', "SELECT blocks FROM user_tables WHERE table_name = 'ZB2';"));
    expect(out).not.toMatch(/BLOCKS -+ 0 /);
  });
});
