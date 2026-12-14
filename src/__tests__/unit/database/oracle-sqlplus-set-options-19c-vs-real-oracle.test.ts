/*
 * SET/SHOW against SQL*Plus 19.9 (battery q274): SET PAUSE ON|OFF|'text' and
 * SHOW PAUSE ("PAUSE is ON and set to ..."), SET HEADSEP ON, and an empty
 * quoted string refused for UNDERLINE and HEADSEP (SP2-0272). PAUSE is stored
 * and rendered but does not stop output at page ends (the real box accepts it
 * too; paging prompts have no terminal in a script). 3 of 5 cases fail before
 * the fix; the witness (SHOW UNDERLINE) and the SET HEADSEP ON case pass either way.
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

describe('SQL*Plus SET options 19c', () => {
  it('witness: show underline default', async () => {
    expect(await sql('show underline')).toContain('underline "-" (hex 2d)');
  });
  it('set pause', async () => {
    const out = await sql("set pause 'press'\nshow pause\nset pause off\nshow pause");
    expect(out).toContain('PAUSE is ON and set to "press"');
    expect(out).toContain('PAUSE is OFF');
  });
  it('set headsep on', async () => {
    expect(await sql('set headsep on\nshow headsep')).toContain('headsep "|" (hex 7c)');
  });
  it('empty quoted underline and headsep', async () => {
    const out = await sql("set underline ''\nset headsep ''");
    expect(out).toContain('SP2-0272: underline character cannot be alphanumeric or whitespace');
    expect(out).toContain('SP2-0272: headsep character cannot be alphanumeric or whitespace');
  });
  it('underline stays after the refusal', async () => {
    expect(await sql("set underline ''\nshow underline")).toContain('underline "-" (hex 2d)');
  });
});
