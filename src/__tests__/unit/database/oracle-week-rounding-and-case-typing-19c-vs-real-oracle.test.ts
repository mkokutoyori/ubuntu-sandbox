/*
 * Measured on Oracle 19c EE 19.9 (q141-q145): ROUND of a date to IW, WW and W goes to the nearest week start (the
 * half week is 3.5 days) where the simulator returned the date itself; CASE NULL WHEN NULL is not a match (the
 * comparison is unknown) and a CASE whose operand is the NULL literal is typed from its branches; a constant CASE or
 * DECODE that matches nothing takes the type of its first result (a character one has no length), and an explicit
 * ELSE NULL does not fold. Before the fix 4 of 5 fail; the witness is the ROUND to MM/Q/YYYY that already worked.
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

const flat = (text: string): string => text.replace(/\s+/g, ' ');

describe('date rounding to a week and CASE typing', () => {
  it('witness: ROUND to a month, a quarter and a year', async () => {
    expect(flat(await sql("select round(date '2024-05-17','MM'), round(date '2024-05-17','YYYY') from dual;"))).toContain('01-JUN-24 01-JAN-24');
  });
  it('ROUND to IW goes to the Monday nearest', async () => {
    expect(flat(await sql("select round(date '2024-05-16','IW'), round(date '2024-05-17','IW'), round(date '2024-05-19','IW') from dual;"))).toContain('13-MAY-24 20-MAY-24 20-MAY-24');
  });
  it('ROUND to WW and W follow the weekday of January 1st and of the 1st of the month', async () => {
    expect(flat(await sql("select round(date '2024-05-17','WW'), round(date '2024-05-17','W'), round(date '2024-05-25','W') from dual;"))).toContain('20-MAY-24 15-MAY-24 22-MAY-24');
  });
  it('CASE NULL WHEN NULL takes the ELSE', async () => {
    expect(flat(await sql('select case null when null then 1 else 2 end c1 from dual;'))).toContain(' 2');
  });
  it('a constant CASE or DECODE with no match takes the type of its first result', async () => {
    expect(await sql('set pagesize 100', "select case when 1=2 then date '2024-01-01' end d, decode(1,2,1) n, case null when 1 then 1 end c from dual;")).toMatch(/D\s+N\s+C\n-{9} -{10} -{10}/);
  });
});
