/*
 * Measured on Oracle 19c EE 19.9 (q130, q131, q132): the 19c SQL*Plus client has no SET DESCRIBE ANNOTATION, no
 * SET/SHOW JSONPRINT and no SET/SHOW NETTIMEOUT (23ai options: SP2-0158 unknown option, or the SET DESCRIBE usage);
 * every malformed SET DESCRIBE prints "Usage: SET DESCRIBE [DEPTH {1|n|ALL}] [LINENUM {ON|OFF}] [INDENT {ON|OFF}]",
 * a bare SET DESCRIBE adds SP2-0281, DEPTH 99 is SP2-0547 naming the value, and SHOW DESCRIBE has no ANNOTATION.
 * Before the fix 3 of 4 cases fail; the witness is SET DESCRIBE DEPTH 99.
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

const USAGE = 'Usage: SET DESCRIBE [DEPTH {1|n|ALL}] [LINENUM {ON|OFF}] [INDENT {ON|OFF}]';

describe('19c SQL*Plus client options', () => {
  it('DEPTH out of range names the value (witness)', async () => {
    expect(await sql('set describe depth 99')).toContain('SP2-0547: depth option 99 out of range (1 through 50)');
  });
  it('malformed SET DESCRIBE prints the usage', async () => {
    const out = await sql('set describe bogus on', 'set describe annotation on', 'set describe linenum maybe', 'set describe depth');
    expect(out.split(USAGE).length - 1).toBe(4);
  });
  it('bare SET DESCRIBE and SHOW DESCRIBE', async () => {
    const out = await sql('set describe', 'show describe');
    expect(out).toContain('SP2-0281: describe missing set option');
    expect(out).toContain('describe DEPTH 1 LINENUM OFF INDENT ON');
  });
  it('23ai options are unknown', async () => {
    const out = await sql('set jsonprint normal', 'show nettimeout');
    expect(out).toContain('SP2-0158: unknown SET option "jsonprint"');
    expect(out).toContain('SP2-0158: unknown SHOW option "nettimeout"');
  });
});
