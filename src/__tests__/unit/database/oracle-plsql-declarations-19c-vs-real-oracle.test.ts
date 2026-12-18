/*
 * Measured on Oracle 19c (q311): a NOT NULL variable without initialisation is PLS-00218 (caret on the type); POSITIVE and NATURAL
 * refuse out-of-range initial values with ORA-06502; a FORALL index outside a subscript is PLS-00430 + PLS-00435; INSERT ... VALUES
 * record and UPDATE ... SET ROW = record work; the constant-assignment caret sits on the target.
 * 6 of 9 cases fail before; the witnesses (NATURAL 0, subscripted FORALL, UPDATE SET ROW after a fetched row) pass either way.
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

const block = (text: string) => `set serveroutput on\n${text}\n/`;

const table = ['create table t (id number, v varchar2(10));', 'delete from t;'];

describe('PL/SQL declarations and record DML', () => {
  it('NOT NULL without initialisation is PLS-00218 at the type', async () => {
    const out = await sql(block('declare a number not null; begin null; end;'));
    expect(out).toContain('ORA-06550: line 1, column 11:\nPLS-00218: a variable declared NOT NULL must have an initialization assignment');
  });
  it('POSITIVE refuses 0', async () => {
    expect(await sql(block('declare a positive := 0; begin null; end;'))).toContain('ORA-06502: PL/SQL: numeric or value error\nORA-06512: at line 1');
  });
  it('NATURAL refuses -1', async () => {
    expect(await sql(block('declare a natural := -1; begin null; end;'))).toContain('ORA-06502: PL/SQL: numeric or value error\nORA-06512: at line 1');
  });
  it('witness: NATURAL accepts 0', async () => {
    expect(await sql(block('declare a natural := 0; begin dbms_output.put_line(a); end;'))).toContain('PL/SQL procedure successfully completed.');
  });
  it('FORALL index in VALUES is PLS-00430 and PLS-00435', async () => {
    const out = await sql(...table, block("begin forall i in 1..3 insert into t values (i, 'f'); end;"));
    expect(out).toContain('ORA-06550: line 1, column 46:\nPLS-00430: FORALL iteration variable I is not allowed in this context\nORA-06550: line 1, column 24:\nPLS-00435: DML statement without BULK In-BIND cannot be used inside FORALL');
  });
  it('witness: FORALL with a subscripted collection', async () => {
    const out = await sql(...table, block("declare type n is table of number; a n := n(1,2,3); begin forall i in 1..a.count insert into t values (a(i), 'g'); dbms_output.put_line(sql%rowcount); end;"));
    expect(out).toContain('3');
  });
  it('INSERT VALUES record', async () => {
    const out = await sql(...table, block("declare x t%rowtype; begin x.id := 1; x.v := 'q'; insert into t values x; dbms_output.put_line(sql%rowcount); end;"), 'select id || v from t;');
    expect(out).toContain('1q');
  });
  it('UPDATE SET ROW', async () => {
    const out = await sql(...table, "insert into t values (1, 'a');", block("declare x t%rowtype; begin select * into x from t; x.v := 'z'; update t set row = x where id = 1; dbms_output.put_line(sql%rowcount); end;"), 'select v from t;');
    expect(out).toContain('z');
  });
  it('constant assignment caret on the target', async () => {
    expect(await sql(block('declare a constant number := 1; begin a := 2; end;'))).toContain('ORA-06550: line 1, column 39:');
  });
});
