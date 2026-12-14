/**
 * GRANT of a system privilege or role: the name of the privilege is checked before the grantee.
 * Measured on Oracle 19c (ora19): GRANT nosuchpriv TO <dropped user> answers ORA-01919 with the caret under the
 * privilege name; the simulator answered ORA-01917 for the grantee. 1 of 2 cases fail before the change; the witness
 * (a known privilege granted to a missing user is still ORA-01917) passes either way.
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

const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table to c##z_t;', 'connect c##z_t/x', ...lines);

describe('GRANT checks the privilege name before the grantee', () => {
  it('an unknown privilege name is ORA-01919 even when the grantee is missing', async () => {
    const out = await sql('GRANT nosuchpriv TO c##z_missing;');
    expect(out).toContain("ORA-01919: role 'NOSUCHPRIV' does not exist");
  });
  it('witness: a known privilege granted to a missing user is ORA-01917', async () => {
    const out = await sql('GRANT create session TO c##z_missing;');
    expect(out).toContain("ORA-01917: user or role 'C##Z_MISSING' does not exist");
  });
});
