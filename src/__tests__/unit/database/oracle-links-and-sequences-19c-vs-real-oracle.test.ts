/**
 * Measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), batteries b68/b69: ORA-02019 (unknown database link) has its caret under the link name after '@', and a negative number too wide for its column is shown in scientific notation of the column width (-1.000E+27 in 10 characters, not -1.0000E+27).
 * Discrimination (git stash -- src/database): 2 of 3 cases fail before; the witness (a positive wide number, already 1.0000E+27) passes either way.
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

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\n${lines.join('\n')}\nEXIT\nEOF`);

describe('19c links and scientific numbers', () => {
  it('WITNESS: a wide positive number', async () => {
    expect(await sql('select 1e27 from dual;')).toContain('1.0000E+27');
  });
  it('a negative wide number', async () => {
    expect(await sql('select -1e27 from dual;')).toContain('-1.000E+27');
  });
  it('ORA-02019 caret under the link name', async () => {
    expect(await sql('select * from dual@nosuchlink;')).toContain('select * from dual@nosuchlink\n' + ' '.repeat(19) + '*\nERROR at line 1:\nORA-02019: connection description for remote database not found');
  });
});
