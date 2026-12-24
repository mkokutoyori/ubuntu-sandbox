/**
 * DML and conversion messages measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), battery b50: a multi-row VALUES list is ORA-00933 with the caret under the comma after the first row (19c has no such syntax), a text literal compared
 * with a NUMBER column is ORA-01722 under the literal even when the table is empty (DELETE, UPDATE and SELECT), ORA-01843 reads "not a valid month" and ORA-01428 reads "argument '-1' is out of range".
 * Discrimination (git stash -- src/database): 4 of 5 cases fail before; the witness (a single-row insert) passes either way.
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

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);

const lab = (...lines: string[]) => sql('set linesize 200', 'create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table to c##z_t;', 'connect c##z_t/x', 'create table t(id number primary key, n varchar2(5));', ...lines);
const caret = (statement: string, column: number, error: string) => `${statement}\n${' '.repeat(column)}*\nERROR at line 1:\n${error}`;

describe('19c DML', () => {
  it('WITNESS: a single-row insert works', async () => {
    expect(await lab("insert into t(id,n) values (1,'a');")).toContain('1 row created.');
  });
  it('a multi-row VALUES list is ORA-00933 under the comma', async () => {
    expect(await lab("insert into t(id,n) values (1,'a'),(2,'b');")).toContain(caret("insert into t(id,n) values (1,'a'),(2,'b')", 34, 'ORA-00933: SQL command not properly ended'));
  });
  it('a text literal against a NUMBER column is refused on an empty table', async () => {
    const out = await lab("delete from t where id = 'x';", "update t set n = 'a' where id = 'x';", "select * from t where id = 'x';");
    expect(out).toContain(caret("delete from t where id = 'x'", 25, 'ORA-01722: invalid number'));
    expect(out).toContain(caret("update t set n = 'a' where id = 'x'", 32, 'ORA-01722: invalid number'));
    expect(out).toContain(caret("select * from t where id = 'x'", 27, 'ORA-01722: invalid number'));
  });
  it('ORA-01843 is not a valid month', async () => {
    expect(await lab("select to_date('2020-13-01','YYYY-MM-DD') from dual;")).toContain('ORA-01843: not a valid month');
  });
  it('ORA-01428 quotes the argument', async () => {
    expect(await lab('select lpad(\'a\', -1) from dual;', 'select sqrt(-1) from dual;')).toContain("ORA-01428: argument '-1' is out of range");
  });
});
