/**
 * PL/SQL measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), battery b87: %ROWCOUNT, %FOUND and %NOTFOUND of a closed explicit cursor raise ORA-01001, SQL%ROWCOUNT after a FORALL is the total over all iterations, and ORA-06532 reads "Subscript outside of limit".
 * Discrimination (git stash -- src/database): 3 of 4 cases fail before; the witness (%ROWCOUNT of an open cursor) passes either way.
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
const block = (...lines: string[]) => sql('set serveroutput on', 'create table t (id number);', 'insert into t values (1);', 'insert into t values (2);', ...lines);

describe('PL/SQL cursor state and FORALL vs a real Oracle 19c', () => {
  it('witness: %ROWCOUNT of an open cursor', async () => {
    const out = await block('declare cursor c is select id from t; n number; begin open c; fetch c into n; fetch c into n; dbms_output.put_line(c%rowcount); close c; end;', '/');
    expect(out).toContain('2');
  });
  it('%ROWCOUNT of a closed cursor is ORA-01001', async () => {
    const out = await block('declare cursor c is select id from t; n number; begin open c; fetch c into n; close c; dbms_output.put_line(c%rowcount); end;', '/');
    expect(out).toContain('ORA-01001: invalid cursor');
  });
  it('SQL%ROWCOUNT after FORALL is the total', async () => {
    const out = await block('declare type nt is table of number; a nt := nt(5,6,7); begin forall i in 1..a.count insert into t values (a(i)); dbms_output.put_line(sql%rowcount); end;', '/');
    expect(out).toContain('3');
  });
  it('a varray extended past its limit says Subscript', async () => {
    const out = await block('declare type va is varray(2) of number; a va := va(1,2); begin a.extend; end;', '/');
    expect(out).toContain('ORA-06532: Subscript outside of limit');
  });
});
