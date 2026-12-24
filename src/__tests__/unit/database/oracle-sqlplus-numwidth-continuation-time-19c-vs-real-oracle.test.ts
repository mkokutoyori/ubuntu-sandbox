/*
 * Measured on SQL*Plus 19.9 against Oracle 19c:
 * - a number wider than SET NUMWIDTH is printed in fixed notation rounded to the width; scientific notation
 *   is chosen only when it keeps more significant digits and has room for "d.dE+nn" (7 characters); otherwise
 *   "####" for a large value and 0 for a tiny one (numwidth 4: 123456 -> ####, 0.123456 -> .123);
 * - a line ending in "-" continues on the next line, inside a SQL statement too (select 1 -<newline>+ 2 = 3),
 *   and a lone "-" or a comment line does not;
 * - SET TIME ON|OFF and SHOW TIME exist;
 * - SET LINESIZE 32768, PAGESIZE 50001 and NUMWIDTH 0 answer SP2-0267 with the allowed range.
 * Before the fix 3 of 6 cases fail; the witness (numwidth 10), the scientific-choice case (already right at width 10) and SHOW TIME (printed anyway) pass either way.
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


describe('SQL*Plus numwidth, continuation and time against 19c', () => {
  it('numwidth 10 keeps fixed notation (witness)', async () => {
    expect(await sql('select 12345.6789 x from dual;')).toContain('12345.6789');
  });
  it('narrow numwidth', async () => {
    const out = await sql('set numwidth 4', 'select 123456 x, 12 y, 0.123456 v from dual;');
    expect(out).toContain('####   12 .123');
  });
  it('scientific only when it keeps more digits', async () => {
    const out = await sql('set numwidth 10', 'select 0.0000012345 b, 0.000012345 a from dual;');
    expect(out).toContain('1.2345E-06 .000012345');
  });
  it('continuation inside a statement', async () => {
    expect(await sql('select 1 -', ' + 2 y from dual;')).toMatch(/\b3\b/);
    expect(await sql('select 5 --', ' +3 y from dual;')).toMatch(/\b2\b/);
  });
  it('set time and show time', async () => {
    expect(await sql('set time off', 'show time')).toContain('time OFF');
  });
  it('range errors', async () => {
    const out = await sql('set linesize 32768', 'set pagesize 50001', 'set numwidth 0');
    expect(out).toContain('SP2-0267: linesize option 32768 out of range (1 through 32767)');
    expect(out).toContain('SP2-0267: pagesize option 50001 out of range (0 through 50000)');
    expect(out).toContain('SP2-0267: numwidth option 0 out of range (2 through 128)');
  });
});
