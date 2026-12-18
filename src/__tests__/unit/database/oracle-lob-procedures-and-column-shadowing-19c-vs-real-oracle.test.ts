/*
 * Measured on Oracle 19c (19.9), batteries q237-q242. DBMS_LOB.READ, ERASE, COPY, OPEN, CLOSE and ISOPEN were accepted and did nothing
 * (the buffer stayed empty, ERASE changed nothing, ISOPEN was ORA-00904); WRITE/WRITEAPPEND/TRIM accepted an amount of 0 where 19c
 * says ORA-21560; UTL_RAW.CONCAT and REVERSE took the column width of the string functions of the same name; and, inside embedded
 * SQL, a PL/SQL variable named like a column replaced the column (`select c into r from t` returned the variable), where 19c lets
 * the column win. 7 of 8 fail before; the witness is a variable that is not a column name, substituted either way.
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

describe('LOB procedures and name resolution in embedded SQL vs real Oracle 19c', () => {
  const block = async (declare: string, body: string) => sql('set serveroutput on', `declare ${declare} begin ${body} end;`, '/');
  it('READ fills the buffer and the amount', async () => {
    expect(await block("c clob := 'abcdef'; n number := 4; v varchar2(20);", "dbms_lob.read(c, n, 3, v); dbms_output.put_line(n||' '||v);")).toContain('4 cdef');
  });
  it('ERASE blanks the range', async () => {
    expect(await block("c clob := 'abcdef'; n number := 2;", "dbms_lob.erase(c, n, 2); dbms_output.put_line(replace(c,' ','_'));")).toContain('a__def');
  });
  it('COPY writes the source piece', async () => {
    expect(await block("c clob := 'abcdef'; d clob := 'XY';", 'dbms_lob.copy(c, d, 2, 2, 1); dbms_output.put_line(c);')).toContain('aXYdef');
  });
  it('OPEN and CLOSE drive ISOPEN', async () => {
    expect(await block("c clob := 'abc';", 'dbms_lob.open(c, dbms_lob.lob_readonly); dbms_output.put_line(dbms_lob.isopen(c)); dbms_lob.close(c); dbms_output.put_line(dbms_lob.isopen(c));')).toMatch(/^1\n0$/m);
  });
  it('refuses a WRITE amount of 0 with ORA-21560', async () => {
    expect(await block("c clob := 'x';", "dbms_lob.write(c, 0, 1, 'a');")).toContain('ORA-21560: argument 2 is null, invalid, or out of range');
  });
  it('gives UTL_RAW.CONCAT the width of a RAW column', async () => {
    expect(await sql('set pagesize 10', "select utl_raw.concat('41','42') from dual;")).toMatch(/^-{20,}$/m);
  });
  it('lets a column win over a variable of the same name', async () => {
    const out = await sql('set serveroutput on', "create table t(c varchar2(10));", "insert into t values ('col');", "declare c varchar2(10) := 'var'; r varchar2(10); begin select c into r from t; dbms_output.put_line(r); end;", '/');
    expect(out).toMatch(/^col$/m);
  });
  it('still substitutes a variable that is not a column (witness)', async () => {
    const out = await sql('set serveroutput on', "create table t(c varchar2(10));", "insert into t values ('col');", "declare v varchar2(10) := 'col'; n number; begin select count(*) into n from t where c = v; dbms_output.put_line(n); end;", '/');
    expect(out).toMatch(/^1$/m);
  });
});
