/**
 * Role error wording of 19c (measured on Oracle 19.9, ora19, battery b203): ORA-01924 reads `role 'X' not granted or does not
 * exist` and ORA-01955 reads `DEFAULT ROLE 'X' not granted to user` (the simulator carried the 23ai sentences), and SET ROLE
 * puts the ORA-01924 caret under the role name. 3 of 4 cases fail before (GRANT of an unknown role as sysdba is ORA-01919 on both sides and is not pinned); the witness (a granted role in SET ROLE) passes either way.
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

const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table, create view to c##z_t;', 'connect c##z_t/x', ...lines);

describe('role errors of 19c', () => {
  it('SET ROLE of an unknown role: wording and caret under the name', async () => {
    const lines = (await sql('SET ROLE nosuch;')).split('\n');
    const at = lines.findIndex(line => line.startsWith('SET ROLE'));
    expect(lines.join('\n')).toContain("ORA-01924: role 'NOSUCH' not granted or does not exist");
    expect(lines[at + 1].indexOf('*')).toBe(lines[at].indexOf('nosuch'));
  });
  it('GRANT of an unknown role without GRANT ANY ROLE', async () => {
    await lab('GRANT nosuch TO c##z_t;');
    expect((await lab('GRANT nosuch TO c##z_t;'))).toContain("ORA-01924: role 'NOSUCH' not granted or does not exist");
  });
  it('ALTER USER DEFAULT ROLE of a role not granted', async () => {
    await sql('CREATE USER c##z_t IDENTIFIED BY x;', 'CREATE ROLE c##z_r;');
    expect(await sql('ALTER USER c##z_t DEFAULT ROLE c##z_r;')).toContain("ORA-01955: DEFAULT ROLE 'C##Z_R' not granted to user");
  });
  it('witness: SET ROLE of a granted role works', async () => {
    await sql('CREATE USER c##z_t IDENTIFIED BY x;', 'CREATE ROLE c##z_r;', 'GRANT c##z_r TO c##z_t;', 'GRANT CREATE SESSION TO c##z_t;');
    const out = await sql('connect c##z_t/x', 'SET ROLE c##z_r;', 'SELECT COUNT(*) FROM session_roles;');
    expect(out).not.toContain('ORA-01924');
  });
});
