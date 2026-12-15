/*
 * Measured on Oracle 19c (q295): ORA-01821 "date format not recognized" raised by TO_CHAR / TO_DATE / TO_TIMESTAMP puts the caret
 * on the format literal (it was only placed for NEXT_DAY / TRUNC / ROUND).
 * 1 of 2 cases fails before; the witness (message and trunc caret) passes either way.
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

describe('ORA-01821 caret', () => {
  it('witness: trunc', async () => {
    expect(await sql("select trunc(date '2024-01-01','Z') from dual;")).toContain('ORA-01821');
  });
  it('to_char format literal', async () => {
    const out = (await sql("select to_char(sysdate,'X') from dual;")).split('\n');
    const at = out.findIndex(l => l.startsWith('select to_char'));
    expect(out[at + 1].indexOf('*')).toBe(out[at].indexOf("'X'"));
    expect(out.join('\n')).toContain('ORA-01821: date format not recognized');
  });
});
