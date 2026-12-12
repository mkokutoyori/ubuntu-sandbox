/**
 * Ambiguity, USING, aggregate operands and set-operation ORDER BY against Oracle Database Free 23.26.4 (docker), battery b52: an ambiguous column names itself and its tables (ORA-00918 "A: column ambiguously specified -
 * appears in U and T", blank names for an explicit JOIN) with the caret under it, a qualified column that is part of a USING clause is ORA-25154, SUM of a non-numeric string is ORA-01722 naming the column and AVG of a DATE
 * is ORA-00932, HAVING without GROUP BY names its ungrouped column (ORA-00979), LEVEL without CONNECT BY is ORA-01788 (caret under the FROM table), and an ORDER BY of a set operation only sees the first query's names (ORA-00904).
 * Discrimination (git stash -- src/database): 7 of 8 cases fail before; the witness (an unambiguous join works) passes either way.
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
const flat = (text: string) => text.replace(/\n+/g, '\n').replace(/virtual column\nexpression/, 'virtual column expression');


const lab = (...lines: string[]) => sql('set linesize 200', 'create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table to c##z_t;', 'connect c##z_t/x', 'create table t(a number, b varchar2(5), c date);', 'create table u(a number, x number);', "insert into t values (1, 'x', sysdate);", 'insert into u values (1, 10);', ...lines);
const caret = (statement: string, column: number, error: string) => `${statement}\n${' '.repeat(column)}*\nERROR at line 1:\n${error}`;

describe('ambiguity, USING and aggregates', () => {
  it('WITNESS: a qualified join works', async () => {
    expect(await lab('select t.a, u.x from t join u on t.a = u.a;')).toMatch(/1\s+10/);
  });
  it('an ambiguous column names its tables', async () => {
    expect(await lab('select a from t, u;')).toContain(caret('select a from t, u', 7, 'ORA-00918: A: column ambiguously specified - appears in U and T'));
  });
  it('an ambiguous column of an explicit JOIN has blank names', async () => {
    expect(await lab('select a from t join u on t.a = u.a;')).toContain('ORA-00918: A: column ambiguously specified - appears in  and ');
  });
  it('a qualified USING column is ORA-25154', async () => {
    expect(await lab('select t.a from t join u using (a);')).toContain(caret('select t.a from t join u using (a)', 7, 'ORA-25154: column part of USING clause cannot have qualifier'));
  });
  it('SUM of text and AVG of a date are typed errors', async () => {
    const out = await lab('select sum(b) from t;', 'select avg(c) from t;');
    expect(out).toContain(caret('select sum(b) from t', 11, "ORA-01722: unable to convert string value containing 'x' to a number: B"));
    expect(out).toContain(caret('select avg(c) from t', 11, 'ORA-00932: expression is of data type DATE, which is incompatible with expected data type NUMBER'));
  });
  it('HAVING without GROUP BY names the ungrouped column', async () => {
    expect(await lab('select a from t having a > 1;')).toContain(caret('select a from t having a > 1', 23, 'ORA-00979: "A": must appear in the GROUP BY clause or be used in an aggregate function'));
  });
  it('LEVEL without CONNECT BY is ORA-01788', async () => {
    expect(await lab('select level from t;')).toContain(caret('select level from t', 18, 'ORA-01788: CONNECT BY clause required in this query block'));
  });
  it('ORDER BY of a set operation only sees the first query names', async () => {
    expect(await lab('select a from t union select x from u order by x;')).toContain(caret('select a from t union select x from u order by x', 47, 'ORA-00904: "X": invalid identifier'));
  });
});
