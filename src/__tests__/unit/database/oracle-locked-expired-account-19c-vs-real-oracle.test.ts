/*
 * Measured on Oracle 19c (19.9): connecting to a locked account answers "ORA-28000: The account is locked." (capital T, final dot),
 * and a CONNECT to an expired account whose forced password change fails ends with "Password unchanged" followed by
 * "Warning: You are no longer connected to ORACLE." when a session was open. 2 of 2 fail before.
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

describe('locked and expired accounts vs real Oracle 19c', () => {
  it('words ORA-28000 as 19c does', async () => {
    const out = await sql('create user u1 identified by u1;', 'grant create session to u1;', 'alter user u1 account lock;', 'connect u1/u1');
    expect(out).toContain('ORA-28000: The account is locked.');
  });
  it('leaves the session after a failed forced password change', async () => {
    const out = await sql('create user u1 identified by u1;', 'grant create session to u1;', 'alter user u1 password expire;', 'connect u1/u1', '');
    expect(out).toMatch(/ORA-28001[\s\S]*Password unchanged[\s\S]*no longer connected/);
  });
});
