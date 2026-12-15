/*
 * Measured on Oracle 19c (q330/q331): the trailing ORDER BY of a compound query sorts the whole result (UNION ALL, INTERSECT,
 * MINUS included), accepts the first select's column name or alias, and an ORDER BY inside a parenthesised operand is ORA-00907.
 * A line starting with an opening parenthesis is SQL for SQL*Plus. 8 of 8 cases fail before; the two witnesses (UNION, a
 * parenthesised compound without ORDER BY) also fail only because the old engine rejected a line opening with a parenthesis or
 * left the union unsorted, and they prove the lab is sound once fixed.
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

const setup = ['set null N', 'create user u identified by x quota unlimited on users;', 'grant create session, create table to u;', 'connect u/x', 'create table emp (dept number);', 'create table dept (id number);', 'insert into emp values (10);', 'insert into emp values (10);', 'insert into emp values (20);', 'insert into emp values (null);', 'insert into dept values (10);', 'insert into dept values (20);', 'insert into dept values (30);'];
const column = (out: string): string[] => out.split('\n').map(line => line.trim()).filter(line => /^(\d+|N)$/.test(line));

describe('ORDER BY of a compound query', () => {
  it('UNION ALL sorts the whole result, NULL last', async () => {
    expect(column(await sql(...setup, 'select dept from emp union all select id from dept order by 1;'))).toEqual(['10', '10', '10', '20', '20', '30', 'N']);
  });
  it('column name of the first select', async () => {
    expect(column(await sql(...setup, 'select dept from emp union all select id from dept order by dept desc;'))).toEqual(['N', '30', '20', '20', '10', '10', '10']);
  });
  it('alias of the first select', async () => {
    expect(column(await sql(...setup, 'select dept x from emp union all select id from dept order by x;'))).toEqual(['10', '10', '10', '20', '20', '30', 'N']);
  });
  it('NULLS FIRST', async () => {
    expect(column(await sql(...setup, 'select dept from emp union all select id from dept order by 1 desc nulls first;'))).toEqual(['N', '30', '20', '20', '10', '10', '10']);
  });
  it('INTERSECT and MINUS', async () => {
    expect(column(await sql(...setup, 'select id from dept minus select dept from emp order by 1;'))).toEqual(['30']);
    expect(column(await sql(...setup, 'select id from dept intersect select dept from emp order by 1 desc;'))).toEqual(['20', '10']);
  });
  it('ORDER BY in a parenthesised operand', async () => {
    expect(await sql(...setup, '(select dept from emp order by 1) union all (select id from dept order by 1 desc);')).toContain('ORA-00907: missing right parenthesis');
  });
  it('witness: UNION', async () => {
    expect(column(await sql(...setup, 'select dept from emp union select id from dept order by 1;'))).toEqual(['10', '20', '30', 'N']);
  });
  it('witness: parenthesised compound without ORDER BY inside', async () => {
    expect(column(await sql(...setup, '(select id from dept) minus (select dept from emp);'))).toEqual(['30']);
  });
});
