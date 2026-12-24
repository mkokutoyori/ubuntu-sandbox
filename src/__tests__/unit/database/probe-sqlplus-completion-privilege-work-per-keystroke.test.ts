/*
 * Probe: completion in SQL*Plus became slow as soon as the database held a few users and tables. One keystroke asks the sub-shell five
 * questions (completionStart, getCompletionItems, completionEnd, getCompletions for the grey preview, diagnose), and the popup view asks
 * them again on every render. Each answer listed the dictionary views the user may query and the relations of every schema, and each of
 * those hundreds of checks recomputed the user's role closure from the whole role-grant list: `mayQueryDictionaryView` -> `isDba` ->
 * `getEffectiveRoles`, and `mayRead` -> `hasObjectPrivilege` -> `getEffectiveRoles` twice per table. Profiled as SYSTEM on ten users of
 * twenty tables: 35 to 60 ms per question on `SELECT * FROM d`, two thirds of it in `hasSystemPrivilegeViaRoles` and `getEffectiveRoles`.
 *
 * The probe counts the reads of the role-grant list (`getRoleGrants`) during one keystroke's questions, which is what the cost grows
 * with, rather than timing them. Discriminated with `git stash`: 1 of 3 cases fails before the change, COUNT (122912 reads for one
 * keystroke before, 4 after: one per question, each question now working on one snapshot of the grants that it forgets on return).
 * The WITNESS (the items offered are the dictionary views and the user's tables) and RIGHTS (a grant typed in another session changes
 * what the same line offers, and a revoke takes it back) pass either way: they prove that the lab is sound and that no answer is kept
 * across a change of rights.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { getOracleDatabase, resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  Logger.reset();
});

function populated(): { server: LinuxServer; sys: SqlPlusSubShell } {
  const server = new LinuxServer('linux-server', 'cmp', 100, 100);
  const sys = SqlPlusSubShell.create(server, ['/', 'as', 'sysdba']).subShell;
  for (let user = 1; user <= 10; user++) {
    sys.processLine(`CREATE USER app${user} IDENTIFIED BY "Pw1234";`);
    sys.processLine(`GRANT CREATE SESSION, CREATE TABLE, UNLIMITED TABLESPACE TO app${user};`);
    for (let table = 1; table <= 20; table++) sys.processLine(`CREATE TABLE app${user}.t${table} (id NUMBER PRIMARY KEY, label VARCHAR2(30));`);
  }
  sys.processLine('CREATE USER clerk IDENTIFIED BY "Pw1234";');
  sys.processLine('GRANT CREATE SESSION TO clerk;');
  return { server, sys };
}

function keystroke(shell: SqlPlusSubShell, line: string): string[] {
  shell.completionStart(line);
  const items = shell.getCompletionItems(line).map((item) => item.text);
  shell.completionEnd(line);
  shell.getCompletions(line);
  shell.diagnose(line);
  return items;
}

describe('completion work per keystroke', () => {
  it('WITNESS: the popup offers the dictionary views and the tables the user may read', () => {
    const { server } = populated();
    const system = SqlPlusSubShell.create(server, ['system/oracle']).subShell;
    expect(keystroke(system, 'SELECT * FROM d')).toEqual(expect.arrayContaining(['DBA_USERS', 'DBA_TABLES']));
    expect(keystroke(system, 'SELECT * FROM app3.t1')).toEqual(expect.arrayContaining(['T1', 'T10']));
  });

  it('COUNT: one keystroke reads the role-grant list a bounded number of times, not once per view and per table', () => {
    const { server } = populated();
    const system = SqlPlusSubShell.create(server, ['system/oracle']).subShell;
    const catalog = getOracleDatabase(server.getId()).catalog;
    const reads = vi.spyOn(catalog, 'getRoleGrants');
    keystroke(system, 'SELECT * FROM d');
    expect(reads.mock.calls.length).toBeLessThan(200);
  });

  it('RIGHTS: a grant typed in another session changes what the same line offers, and a revoke takes it back', () => {
    const { server, sys } = populated();
    const clerk = SqlPlusSubShell.create(server, ['clerk/Pw1234']).subShell;
    expect(keystroke(clerk, 'SELECT * FROM dba_u')).not.toContain('DBA_USERS');
    sys.processLine('GRANT SELECT_CATALOG_ROLE TO clerk;');
    expect(keystroke(clerk, 'SELECT * FROM dba_u')).toContain('DBA_USERS');
    sys.processLine('REVOKE SELECT_CATALOG_ROLE FROM clerk;');
    expect(keystroke(clerk, 'SELECT * FROM dba_u')).not.toContain('DBA_USERS');
  });
});
