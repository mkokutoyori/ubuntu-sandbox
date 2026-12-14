/*
 * Measured on Oracle 19c EE 19.9 (q168): COMMENT ON TABLE of a sequence is ORA-02201 (the simulator commented it);
 * COMMENT ON OPERATOR / INDEXTYPE / MINING MODEL name objects of their own kinds, so an unknown one is ORA-29807 /
 * ORA-29833 / ORA-40284 (the simulator parsed them as a TABLE mismatch, ORA-00900). Before the fix 4 of 5 fail; the
 * witness is the comment on a table.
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

describe('COMMENT ON', () => {
  it('WITNESS: a table takes a comment', async () => {
    const out = await sql('create table t (a number);', "comment on table t is 'x';", "select 'C=' || comments from user_tab_comments where table_name = 'T';");
    expect(out).toMatch(/^C=x$/m);
  });
  it('a sequence is refused with ORA-02201', async () => {
    expect(await sql('create sequence sq;', "comment on table sq is 'x';")).toMatch(/^ORA-02201: sequence not allowed here$/m);
  });
  it('an unknown operator is ORA-29807', async () => {
    expect(await sql("comment on operator o is 'x';")).toMatch(/^ORA-29807: specified operator does not exist$/m);
  });
  it('an unknown indextype is ORA-29833', async () => {
    expect(await sql("comment on indextype it is 'x';")).toMatch(/^ORA-29833: indextype does not exist$/m);
  });
  it('an unknown mining model is ORA-40284', async () => {
    expect(await sql("comment on mining model m is 'x';")).toMatch(/^ORA-40284: model does not exist$/m);
  });
});
