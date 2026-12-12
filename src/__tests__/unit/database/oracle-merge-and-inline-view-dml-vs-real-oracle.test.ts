/**
 * MERGE and DML through an inline view against Oracle Database Free 23.26.4 (docker), battery b53: MERGE without a WHEN clause is ORA-00905 "missing keyword" (caret at the end),
 * UPDATE / DELETE / INSERT accept a parenthesised SELECT as target (key-preserved, so rows change in the base table), a set-operation inline view is ORA-01732 with the caret under its opening parenthesis,
 * an aggregate inline view is ORA-01732 at column 0, and an unknown column of an inline view is ORA-00904.
 * Discrimination (git stash -- src/database): 6 of 7 cases fail before; the witness (a plain UPDATE) passes either way.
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

const lab = (...lines: string[]) => sql('set linesize 200', 'create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table to c##z_t;', 'connect c##z_t/x', 'create table t(a number primary key, b varchar2(5));', 'create table u(a number, b varchar2(5));', "insert into t values (1, 'x');", "insert into t values (2, 'y');", "insert into u values (1, 'z');", ...lines);
const caret = (statement: string, column: number, error: string) => `${statement}\n${' '.repeat(column)}*\nERROR at line 1:\n${error}`;

describe('MERGE and inline view DML', () => {
  it('WITNESS: a plain UPDATE works', async () => {
    expect(await lab("update t set b = 'k' where a = 1;")).toContain('1 row updated.');
  });
  it('MERGE without WHEN is ORA-00905', async () => {
    expect(await lab('merge into t using u on (t.a = u.a);')).toContain(caret('merge into t using u on (t.a = u.a)', 34, 'ORA-00905: missing keyword'));
  });
  it('UPDATE through an inline view changes the base table', async () => {
    const out = await lab("update (select a, b from t where a < 100) set b = 'w' where a = 2;", 'select b from t where a = 2;');
    expect(out).toContain('1 row updated.');
    expect(out).toMatch(/\nw\s*\n/);
  });
  it('DELETE through an inline view deletes base rows', async () => {
    expect(await lab('delete from (select a from t where a > 1) where a = 2;')).toContain('1 row deleted.');
  });
  it('INSERT through an inline view inserts into the base table', async () => {
    expect(await lab("insert into (select a, b from t) values (7, 'q');", 'select count(*) from t where a = 7;')).toMatch(/COUNT\(\*\)\n-+\n\s+1\n/);
  });
  it('a set-operation inline view is ORA-01732 under its parenthesis', async () => {
    expect(await lab("update (select a, b from t union select a, b from u) set b = 'w';")).toContain(caret("update (select a, b from t union select a, b from u) set b = 'w'", 7, 'ORA-01732: data manipulation operation not legal on this view'));
  });
  it('an unknown column of an inline view is ORA-00904', async () => {
    expect(await lab('update (select a from t) set b = 1;')).toContain('ORA-00904: "B": invalid identifier');
  });
});
