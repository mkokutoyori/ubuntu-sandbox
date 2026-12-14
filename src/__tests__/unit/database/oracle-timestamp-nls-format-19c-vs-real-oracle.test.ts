/*
 * Measured on Oracle 19c EE 19.9: after ALTER SESSION SET NLS_TIMESTAMP_FORMAT / NLS_TIMESTAMP_TZ_FORMAT,
 * SQL*Plus shows TIMESTAMP and TIMESTAMP WITH TIME ZONE values with those formats and TO_CHAR(timestamp)
 * without a model uses them too (the simulator always used DD-MON-RR HH.MI.SSXFF AM [TZR]).
 * Before the fix 4 of 5 cases fail; the witness (default format) passes either way.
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


describe('NLS timestamp formats against 19c', () => {
  it('default display (witness)', async () => {
    expect(await sql("select timestamp '2024-05-17 13:45:56.789123' from dual;")).toContain('17-MAY-24 01.45.56.789123000 PM');
  });
  it('timestamp follows NLS_TIMESTAMP_FORMAT', async () => {
    const out = await sql("alter session set nls_timestamp_format='YYYY-MM-DD HH24:MI:SS.FF3';", "select timestamp '2024-05-17 13:45:56.789123' from dual;");
    expect(out).toContain('2024-05-17 13:45:56.789\n');
  });
  it('TO_CHAR of a timestamp without a model', async () => {
    const out = await sql("alter session set nls_timestamp_format='YYYY-MM-DD HH24:MI:SS.FF3';", "select to_char(timestamp '2024-05-17 13:45:56.789123') from dual;");
    expect(out).toContain('2024-05-17 13:45:56.789\n');
  });
  it('timestamp with time zone follows NLS_TIMESTAMP_TZ_FORMAT', async () => {
    const out = await sql("alter session set nls_timestamp_tz_format='YYYY-MM-DD HH24:MI:SS TZR';", "select timestamp '2024-05-17 13:45:56 +02:00' from dual;");
    expect(out).toContain('2024-05-17 13:45:56 +02:00\n');
  });
  it('TO_CHAR of a timestamp with time zone', async () => {
    const out = await sql("alter session set nls_timestamp_tz_format='YYYY-MM-DD HH24:MI:SS TZR';", "select to_char(timestamp '2024-05-17 13:45:56 +02:00') from dual;");
    expect(out).toContain('2024-05-17 13:45:56 +02:00\n');
  });
});
