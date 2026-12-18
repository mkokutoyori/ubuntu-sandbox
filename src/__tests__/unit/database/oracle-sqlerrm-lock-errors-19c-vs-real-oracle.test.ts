/*
 * Measured on Oracle 19c (19.9): SQLERRM(-54) is the full text of ORA-00054; the simulator knew only the codes of its catalogue and
 * answered " 54: non-ORACLE exception" because the text lived as a literal in LockManager. 1 of 2 fail before; the witness is
 * SQLERRM(-1), which the catalogue already carried.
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

describe('SQLERRM of a lock error vs real Oracle 19c', () => {
  it('gives the text of ORA-00054', async () => {
    const out = await sql('set serveroutput on', "begin dbms_output.put_line(sqlerrm(-54)); end;", '/');
    expect(out).toContain('ORA-00054: resource busy and acquire with NOWAIT specified or timeout expired');
  });
  it('gives the text of ORA-00060 and ORA-00001 (witness)', async () => {
    const out = await sql('set serveroutput on', "begin dbms_output.put_line(sqlerrm(-60)||'|'||sqlerrm(-1)); end;", '/');
    expect(out).toContain('ORA-00060: deadlock detected while waiting for resource|ORA-00001: unique constraint (.) violated');
  });
});
