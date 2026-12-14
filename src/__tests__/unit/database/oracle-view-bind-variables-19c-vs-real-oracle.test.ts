/*
 * Measured on Oracle 19c EE 19.9 (q174): CREATE VIEW with a bind variable in its query is ORA-01027 (caret under the
 * table of the FROM clause); the simulator created the view. Before the fix 1 of 2 fails; the witness is a view
 * without a bind variable.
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



const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\n${lines.join('\n')}\nEXIT\nEOF`);

describe('view with a bind variable', () => {
  it('WITNESS: a plain view is created', async () => {
    expect(await sql('create view v as select 1 a from dual;')).toMatch(/^View created\.$/m);
  });
  it('a bind variable is ORA-01027', async () => {
    const out = await sql('create view v as select 1 a from dual where 1 = :x;', "select 'N=' || count(*) from dba_views where view_name = 'V' and owner = 'SYS';");
    expect(out).toMatch(/^ORA-01027: bind variables not allowed for data definition operations$/m);
    expect(out).toMatch(/^N=0$/m);
  });
});
