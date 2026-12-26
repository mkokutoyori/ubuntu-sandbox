/**
 * What a dynamic statement whose quotes do not match answers on the 19.3 image (OPEN … FOR and EXECUTE IMMEDIATE, SQL*Plus): the
 * server parses from left to right and reports the first fault, so an apostrophe inside a name ('O'Brien%') is ORA-00933, ORA-00920
 * or ORA-00917 according to the place, and ORA-01756 is kept for a string that is itself the first fault. Before the change an
 * unmatched quote was ORA-01756 whatever stood before it, and a missing comma in VALUES was ORA-00907: five of the eight rows fall.
 * The two ORA-01756 rows and the ORA-00920 one pass either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { typed } from '../../support/sqlplusTyping';

let shell: SqlPlusSubShell;

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  shell = SqlPlusSubShell.create(new LinuxServer('linux-server', 'srv', 100, 100), ['/', 'as', 'sysdba']).subShell;
  typed(shell, 'CREATE OR REPLACE PROCEDURE essai_dyn(q VARCHAR2) IS\n  c SYS_REFCURSOR;\nBEGIN\n  OPEN c FOR q;\n  CLOSE c;\nEND;');
});

describe('a dynamic statement with an unmatched quote', () => {
  it.each([
    ["select 1 from dual where dummy like ''O''Brien%''", 'ORA-00933: SQL command not properly ended'],
    ["select 1 from dual where dummy like ''abc", 'ORA-01756: quoted string not properly terminated'],
    ["select 1 from dual where dummy = ''x'' and ''abc", 'ORA-01756: quoted string not properly terminated'],
    ["select zz from dual where ''O''Brien", 'ORA-00920: invalid relational operator'],
    ["select 1 frm dual where ''abc", 'ORA-00923: FROM keyword not found where expected'],
  ])('OPEN FOR %s', (query, message) => {
    expect(typed(shell, `EXEC essai_dyn('${query}')`)).toContain(`${message}\nORA-06512: at "SYS.ESSAI_DYN", line 4\nORA-06512: at line 1`);
  });

  it.each([
    ["delete from dual where dummy=''O''Brien%''", 'ORA-00933: SQL command not properly ended'],
    ["insert into dual values (''O''Brien'')", 'ORA-00917: missing comma'],
  ])('EXECUTE IMMEDIATE %s', (statement, message) => {
    expect(typed(shell, `EXEC EXECUTE IMMEDIATE '${statement}'`)).toContain(`${message}\nORA-06512: at line 1`);
  });

  it('misses a comma in VALUES, a parenthesis in an IN list', () => {
    expect(typed(shell, "INSERT INTO dual VALUES ('O' Brien);")).toMatch(/^ {29}\*\r?\nERROR at line 1:\r?\nORA-00917: missing comma/m);
    expect(typed(shell, 'SELECT 1 FROM dual WHERE 1 IN (1 2);')).toMatch(/^ {33}\*\r?\nERROR at line 1:\r?\nORA-00907: missing right parenthesis/m);
  });
});
