/**
 * Table privileges measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), battery b115: GRANT ALL on a table records ALTER, DEBUG, DELETE, FLASHBACK, INDEX, INSERT, ON COMMIT REFRESH, QUERY REWRITE, READ, REFERENCES, SELECT, UPDATE; ASSERTION REFERENCES is a 23ai privilege and the simulator recorded it.
 * Discrimination (git stash -- src/database): 1 of 2 cases fails before; the witness (SELECT is recorded) passes either way.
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
const lab = ['create user c##z_u identified by x;', 'create table c##z_t (id number);', 'grant all on c##z_t to c##z_u;'];

describe('GRANT ALL on a table', () => {
  it('does not record ASSERTION REFERENCES', async () => {
    expect(await sql(...lab, "select privilege from dba_tab_privs where grantee = 'C##Z_U' order by 1;")).not.toContain('ASSERTION REFERENCES');
  });
  it('witness: SELECT and UPDATE are recorded', async () => {
    const out = await sql(...lab, "select privilege from dba_tab_privs where grantee = 'C##Z_U' order by 1;");
    expect(out).toContain('SELECT');
    expect(out).toContain('UPDATE');
  });
});
