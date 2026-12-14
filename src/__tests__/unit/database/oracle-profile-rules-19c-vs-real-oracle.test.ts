/**
 * Profiles and ALTER USER (measured on Oracle 19c 19.9, ora19, battery b202): PASSWORD_ROLLOVER_TIME is not a 19.9 resource
 * (CREATE PROFILE refuses it with ORA-02376 and DBA_PROFILES does not list it); ALTER USER ... IDENTIFIED BY "" is ORA-01741
 * with the caret under the quotes; DROP PROFILE DEFAULT is ORA-00931 with the caret under DEFAULT. 4 of 5 cases fail before
 * the change; the witness (a real resource, FAILED_LOGIN_ATTEMPTS, listed) passes either way.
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

describe('profiles of 19.9', () => {
  it('witness: DBA_PROFILES lists FAILED_LOGIN_ATTEMPTS', async () => {
    expect(await sql("SELECT COUNT(*) FROM dba_profiles WHERE resource_name = 'FAILED_LOGIN_ATTEMPTS';")).toMatch(/^\s*\d+\s*$/m);
    expect(await sql("SELECT COUNT(*) FROM dba_profiles WHERE resource_name = 'FAILED_LOGIN_ATTEMPTS';")).not.toMatch(/^\s*0\s*$/m);
  });
  it('DBA_PROFILES does not list PASSWORD_ROLLOVER_TIME', async () => {
    expect(await sql("SELECT COUNT(*) FROM dba_profiles WHERE resource_name = 'PASSWORD_ROLLOVER_TIME';")).toMatch(/^\s*0\s*$/m);
  });
  it('CREATE PROFILE refuses PASSWORD_ROLLOVER_TIME with ORA-02376', async () => {
    expect(await sql('CREATE PROFILE c##z_p LIMIT PASSWORD_ROLLOVER_TIME 1;')).toContain('ORA-02376');
  });
  it('ALTER USER IDENTIFIED BY "" is ORA-01741', async () => {
    await sql('CREATE USER c##z_t IDENTIFIED BY x;');
    const out = await sql('ALTER USER c##z_t IDENTIFIED BY "";');
    expect(out).toContain('ORA-01741');
  });
  it('DROP PROFILE DEFAULT is ORA-00931 with the caret under DEFAULT', async () => {
    const lines = (await sql('DROP PROFILE DEFAULT;')).split('\n');
    const at = lines.findIndex(line => line.startsWith('DROP PROFILE'));
    expect(lines[at + 1].indexOf('*')).toBe(lines[at].indexOf('DEFAULT'));
    expect(lines.join('\n')).toContain('ORA-00931');
  });
});
