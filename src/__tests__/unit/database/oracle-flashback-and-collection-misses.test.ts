/**
 * Flashback query errors and collection misses against Oracle Database Free 23.26.4 (docker), b174 battery: ORA-08181 and ORA-08186 of AS OF carry the caret under the table name,
 * and reading a deleted element lying inside a nested table is NO_DATA_FOUND (ORA-01403) while an index beyond the last element stays ORA-06533.
 * Discrimination (git stash -- src/database): 3 of 4 cases fail before; the witness (index beyond count) passes either way.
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

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset serveroutput on\n${lines.join('\n')}\nEXIT\nEOF`);

describe('flashback query errors and collection misses', () => {
  it('ORA-08181 points at the table', async () => {
    const out = await sql('create table c##z_t (id number);', 'select * from c##z_t as of scn 1;');
    expect(out).toContain('select * from c##z_t as of scn 1\n              *\nERROR at line 1:\nORA-08181');
  });
  it('ORA-08186 points at the table', async () => {
    const out = await sql('create table c##z_t (id number);', 'select * from c##z_t as of timestamp (systimestamp + interval \'1\' day);');
    expect(out).toContain('select * from c##z_t as of timestamp (systimestamp + interval \'1\' day)\n              *\nERROR at line 1:\nORA-08186');
  });
  it('a deleted element inside a nested table is NO_DATA_FOUND', async () => {
    const out = await sql('declare type t is table of number; a t := t(1,2,3); begin a.delete(2); dbms_output.put_line(a(2)); exception when others then dbms_output.put_line(sqlerrm); end;', '/');
    expect(out).toContain('ORA-01403: no data found');
  });
  it('WITNESS: an index beyond the count is ORA-06533', async () => {
    const out = await sql('declare type t is table of number; a t := t(1,2,3); begin dbms_output.put_line(a(9)); exception when others then dbms_output.put_line(sqlerrm); end;', '/');
    expect(out).toContain('ORA-06533: Subscript beyond count');
  });
});
