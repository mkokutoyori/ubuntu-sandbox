/**
 * Updates through a join view measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), battery b113: updating a column of a table that is not key-preserved in the join is refused with ORA-01779 (caret under the column) and changes nothing; the simulator updated the rows.
 * Discrimination (git stash -- src/database): 2 of 3 cases fail before; the witness (the key-preserved table of a join on its primary key updates) passes either way.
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



const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\n${lines.join('\n')}\nEXIT\nEOF`);
const lab = [
  'create table c##z_a (id number primary key, sal number);',
  'create table c##z_b (id number, nm varchar2(10));',
  'insert into c##z_a values (1, 10);',
  'insert into c##z_b values (1, \'x\');',
];

describe('update through a join view', () => {
  it('refuses a non key-preserved table', async () => {
    expect(await sql(...lab, 'update (select a.sal s from c##z_a a join c##z_b b on a.id = b.id) set s = 0;')).toContain('ORA-01779: cannot modify a column which maps to a non key-preserved table');
  });
  it('changes nothing', async () => {
    const out = await sql(...lab, 'update (select a.sal s from c##z_a a join c##z_b b on a.id = b.id) set s = 0;', 'select sal from c##z_a;');
    expect(out).toMatch(/\n\s+10\n/);
  });
  it('witness: the table joined on its primary key updates', async () => {
    const out = await sql(...lab, 'update (select b.nm s from c##z_a a join c##z_b b on a.id = b.id) set s = \'y\';');
    expect(out).toContain('1 row updated.');
  });
});
