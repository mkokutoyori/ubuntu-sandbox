/*
 * Measured on Oracle 19c EE 19.9 (q175, q176): DROP PUBLIC SYNONYM needs the DROP PUBLIC SYNONYM privilege (ORA-01031,
 * caret under the name) even for a user that created the synonym with CREATE PUBLIC SYNONYM; COMMENT ON TABLE of a
 * synonym whose target is gone is ORA-00980 (the simulator said ORA-00942). Before the fix 2 of 3 fail; the witness
 * is the drop by a user that holds the privilege.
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

const USER = ['create user u1 identified by x;', 'grant create session, create table, create synonym, create public synonym to u1;', 'alter user u1 quota unlimited on users;', 'connect u1/x'];

describe('synonym privileges and dangling targets', () => {
  it('WITNESS: SYS drops a public synonym', async () => {
    expect(await sql('create table t (a number);', 'create public synonym ps1 for t;', 'drop public synonym ps1;')).toMatch(/^Synonym dropped\.$/m);
  });
  it('an ordinary user cannot drop a public synonym', async () => {
    const out = await sql(...USER, 'create table t (a number);', 'create public synonym ps1 for t;', 'drop public synonym ps1;');
    expect(out).toMatch(/^ORA-01031: insufficient privileges$/m);
  });
  it('COMMENT ON a synonym with a missing target is ORA-00980', async () => {
    const out = await sql(...USER, 'create synonym s1 for nope;', "comment on table s1 is 'x';");
    expect(out).toMatch(/^ORA-00980: synonym translation is no longer valid$/m);
  });
});
