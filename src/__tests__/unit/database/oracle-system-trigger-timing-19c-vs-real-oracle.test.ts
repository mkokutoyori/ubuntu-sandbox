/*
 * System-event triggers against Oracle 19c 19.9 (batteries q261, q262): the
 * timing checked before the privilege (BEFORE LOGON ORA-30508, AFTER LOGOFF
 * ORA-30509, BEFORE STARTUP/SERVERERROR ORA-30500, AFTER SHUTDOWN ORA-30501,
 * caret on BEFORE/AFTER) and the DDL event. 4 of 5 cases fail before the fix;
 * the witness (AFTER LOGON on a schema is created) passes either way.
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


const sql = async (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\n${lines.join('\n')}\nEXIT\nEOF`);

describe('system trigger timing 19c', () => {
  const prep = 'create user u1 identified by u1;\ngrant create session, create trigger to u1;\nconnect u1/u1\nset serveroutput on\n';
  it('witness: after logon on schema', async () => {
    expect(await sql(prep + 'create or replace trigger tg after logon on schema begin null; end;\n/')).toContain('Trigger created.');
  });
  it('before logon', async () => {
    const out = await sql(prep + 'create or replace trigger tg before logon on database begin null; end;\n/');
    expect(out).toContain('ORA-30508: client logon triggers cannot have BEFORE type');
    expect(out).toContain(' '.repeat(29) + '*');
  });
  it('after logoff', async () => {
    expect(await sql(prep + 'create or replace trigger tg after logoff on database begin null; end;\n/')).toContain('ORA-30509');
  });
  it('before startup and after shutdown', async () => {
    const out = await sql(prep + 'create or replace trigger tg before startup on database begin null; end;\n/\ncreate or replace trigger tg after shutdown on database begin null; end;\n/');
    expect(out).toContain('ORA-30500');
    expect(out).toContain('ORA-30501');
  });
  it('before ddl on database needs the privilege', async () => {
    expect(await sql(prep + 'create or replace trigger tg before ddl on database begin null; end;\n/')).toContain('ORA-01031: insufficient privileges');
  });
});
