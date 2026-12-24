/*
 * Constructors of collection and object types in SQL, measured on Oracle 19c (q275).
 * select nt(1,2,3) prints NT(1, 2, 3); ot(1,2,3) is ORA-02315; nt('a') is ORA-01722.
 * 3 of 4 cases fail before the fix; the witness (table(nt(5,6))) passes either way.
 * Not covered yet (TODO oracle-object-types-runtime): object columns, t.o.a, object value headers.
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

const types = ['create type nt as table of number;', '/', 'create type ot as object (a number, b varchar2(10));', '/'];

describe('type constructors in SQL', () => {
  it('witness: table() over a constructor', async () => {
    expect(await sql(...types, 'select column_value from table(nt(5,6));')).toMatch(/^\s+6$/m);
  });
  it('collection value', async () => {
    expect(await sql(...types, 'select nt(1,2,3) from dual;')).toContain('NT(1, 2, 3)');
  });
  it('wrong arity', async () => {
    expect(await sql(...types, 'select ot(1,2,3) from dual;')).toContain('ORA-02315: incorrect number of arguments for default constructor');
  });
  it('non numeric element', async () => {
    expect(await sql(...types, "select nt('a') from dual;")).toContain('ORA-01722: invalid number');
  });
});
