/**
 * Battery b25 against Oracle Database Free 23.26.4 (docker): an INSERT into a view naming a column that is an expression (ORA-01733) puts the caret under that column of the INSERT list, not at the statement start.
 * Discrimination (git stash -- src/database): 1 of 2 cases fails before; the witness (the same INSERT without that column) passes either way.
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
const flat = (text: string) => text.replace(/\n+/g, '\n').replace(/virtual column\nexpression/, 'virtual column expression');


describe('view insert of an expression column', () => {
  it('WITNESS: an INSERT without the expression column works', async () => {
    const out = await sql('create table c##z_t(id number, n number);', 'create view c##z_v as select id, n*2 dbl from c##z_t;', 'insert into c##z_v (id) values (1);');
    expect(out).toContain('1 row created.');
  });
  it('ORA-01733 caret under the expression column', async () => {
    const statement = 'insert into c##z_v (id, dbl) values (6,1)';
    const out = await sql('create table c##z_t(id number, n number);', 'create view c##z_v as select id, n*2 dbl from c##z_t;', `${statement};`);
    expect(out).toContain(`${statement}\n${' '.repeat(statement.indexOf('dbl'))}*\nERROR at line 1:\nORA-01733: virtual column not allowed here`);
  });
});
