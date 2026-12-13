/**
 * GREATEST/LEAST argument typing measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), battery b70: the first argument decides the comparison type, so greatest(1,'2') is the number 2 and greatest(1,'x') is ORA-01722 with the caret under 'x', while greatest('a',1) compares as text.
 * Discrimination (git stash -- src/database): 2 of 4 cases fail before (the text-not-a-number and LEAST ones); the witness (greatest(1,2,3)) and the GREATEST header case pass either way (the header is the same whichever the value).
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

describe('19c GREATEST and LEAST typing', () => {
  it('WITNESS: numbers compare as numbers', async () => {
    expect(await sql('select greatest(1,2,3) from dual;')).toContain('         3');
  });
  it('a number first converts the text to a number', async () => {
    expect(await sql("select greatest(1,'2') from dual;")).toContain('GREATEST(1,\'2\')\n---------------\n');
  });
  it('LEAST converts the same way', async () => {
    expect(await sql("select least(5,'3') from dual;")).toMatch(/LEAST\(5,'3'\)\n-+\n\s+3\n/);
  });
  it('text that is not a number', async () => {
    expect(await sql("select greatest(1,'x') from dual;")).toContain("select greatest(1,'x') from dual\n" + ' '.repeat(18) + '*\nERROR at line 1:\nORA-01722: invalid number');
  });
});
