/*
 * Measured on Oracle 19c EE 19.9 (q156-q162): a collection type created with CREATE TYPE (nested table or VARRAY of a
 * scalar) is usable at once: its constructor in PL/SQL (ORA-00904 before), its methods (COUNT, EXTEND, LIMIT), TABLE(nt(...)),
 * TABLE(CAST(nt(...) AS nt)), the COLUMN_VALUE column through the alias, and an unknown name in TABLE() is
 * ORA-00904 "NOSUCH" with the caret under it (the name was printed with doubled quotes). Before the fix 4 of 5 fail;
 * the witness is the predefined SYS.ODCINUMBERLIST, which worked.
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

const lab = (...lines: string[]) => sql('create user c##z_f identified by x quota unlimited on users;', 'grant create session, create type to c##z_f;', 'connect c##z_f/x', "create type nt as table of number;", '/', "create type vt as varray(5) of varchar2(10);", '/', ...lines);

const flat = (text: string): string => text.replace(/\s+/g, ' ');

describe('collection types created with CREATE TYPE', () => {
  it('witness: a predefined collection type in TABLE()', async () => {
    expect(flat(await sql('select * from table(sys.odcinumberlist(1,2));'))).toContain('1 2');
  });
  it('the constructor and the methods in PL/SQL', async () => {
    const out = flat(await lab('set serveroutput on', "declare v vt := vt('p','q'); n nt := nt(1); begin n.extend; n(2) := 5; dbms_output.put_line(v.count||n(2)||v.limit); end;", '/'));
    expect(out).toContain('255');
  });
  it('TABLE() of a constructor and of a CAST, with the alias on COLUMN_VALUE', async () => {
    const out = flat(await lab('select t.column_value from table(vt(\'a\',\'b\')) t where t.column_value > \'a\';', 'select * from table(cast(nt(4,5) as nt));', 'select count(*) from table(nt());'));
    expect(out).toContain('b');
    expect(out).toContain('4 5');
    expect(out).toContain(' 0');
  });
  it('a schema-qualified type name', async () => {
    expect(await lab('select * from table(c##z_f.nt(7));')).toMatch(/\n\s+7\n/);
  });
  it('an unknown name is ORA-00904 with single quotes in the name', async () => {
    const out = await lab('select * from table(nosuch(1));');
    expect(out).toContain('ORA-00904: "NOSUCH": invalid identifier');
    expect(out).toMatch(/\n {20}\*\n/);
  });
});
