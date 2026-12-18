/*
 * Measured on Oracle 19c (19.9, q190): ALTER SESSION SET SQL_TRACE and EVENTS need the ALTER SESSION privilege (CURRENT_SCHEMA, NLS, TIME_ZONE do not);
 * a user with only CREATE SESSION gets ORA-01031. 1 of 2 cases fails before; the witness (a
 * user granted ALTER SESSION) passes either way.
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

describe('alter session privilege', () => {
  it('refuses ALTER SESSION to a user without the privilege', async () => {
    const out = await sql('create user u1 identified by u1;', 'grant create session to u1;', 'connect u1/u1', 'alter session set sql_trace = true;');
    expect(out).toMatch(/ORA-01031/);
  });
  it('witness: accepts it once granted', async () => {
    const out = await sql('create user u1 identified by u1;', 'grant create session, alter session to u1;', 'connect u1/u1', 'alter session set sql_trace = true;');
    expect(out).toMatch(/Session altered/);
  });
});
