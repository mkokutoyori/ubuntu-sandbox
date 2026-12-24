/*
 * Probe - the blank lines SQL*Plus prints around a result, a message and an error, measured on Oracle Database 19c Enterprise
 * Edition 19.3.0.0.0 (container `o19c`, `sqlplus -s`, captures t20b, t20m, t20n and t20q, each block being what 19c printed between
 * two PROMPT markers, Elapsed times replaced by a placeholder; the captures ran under SET TAB OFF, the simulator's default).
 * What 19c prints: under FEEDBACK a result ends with a blank line, and when the row count reaches the threshold the count follows
 * between two blank lines; 'no rows selected' and every statement message (DDL, DML, COMMIT, PL/SQL, compilation warning) stand
 * between two blank lines; under FEEDBACK OFF none of them is printed, and a query prints its rows and nothing after. An error block
 * (ORA after an echoed statement, or after ERROR: for DESC) ends with two blank lines; an SP2 message ends with none. DESC ends with a
 * blank line, for a table as for a procedure, a function or a package. Elapsed follows directly, with no blank line of its own, and is
 * printed after an error too. The simulator printed none of the trailing blank lines, printed a blank line before Elapsed and none
 * after an error, wrote Elapsed as 00:00:000.00, and echoed 20 characters of an unknown command where 19c echoes 10.
 * Discrimination (git stash of src/database and src/terminal): 38 of the 43 cases fail before the fix. The 5 that pass either way
 * are the witnesses that FEEDBACK OFF prints nothing after a DDL, a DML or a PL/SQL block (t20b 6 and 7, t20m 12, and t20m 13 whose
 * DBMS_OUTPUT line is all there is), and SHOW USER (t20m 17), which no rule here touches. Two blocks are compared loosely or not at
 * all: the ORA-04043 of t20q 4 by its code only, because 19c writes 'object nosuch does not exist' where the simulator keeps the
 * 23ai wording another probe pins; and DESC DBA_USERS (t20q 5) is left out, its column list being the 23ai dictionary's.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { resetAllOracleInstances } from '@/terminal/commands/database';

interface Capture {
  readonly name: string;
  readonly preamble: readonly string[];
  readonly cases: readonly (readonly [label: string, statements: readonly string[], expected: readonly (string | RegExp)[]])[];
}

const CAPTURES: readonly Capture[] = [
  { name: 't20b', preamble: [], cases: [
  ['t20b 1', ['select 1 a from dual;'], ['', '         A', '----------', '         1', '']],
  ['t20b 2', ['select 1 a from dual connect by level <= 6;'], ['', '         A', '----------', '         1', '         1', '         1', '         1', '         1', '         1', '', '6 rows selected.', '']],
  ['t20b 3', ['select 1 a from dual where 1 = 0;'], ['', 'no rows selected', '']],
  ['t20b 4', ['create table zzt (a number);'], ['', 'Table created.', '']],
  ['t20b 5', ['drop table zzt;'], ['', 'Table dropped.', '']],
  ['t20b 6', ['set feedback off', 'create table zzt (a number);'], []],
  ['t20b 7', ['drop table zzt;'], []],
  ] },
  { name: 't20m', preamble: [], cases: [
  ['t20m 1', ['create table zzm (a number);'], ['', 'Table created.', '']],
  ['t20m 2', ['insert into zzm values (1);'], ['', '1 row created.', '']],
  ['t20m 3', ['insert into zzm select level from dual connect by level <= 3;'], ['', '3 rows created.', '']],
  ['t20m 4', ['update zzm set a = a + 1;'], ['', '4 rows updated.', '']],
  ['t20m 5', ['delete from zzm where a > 100;'], ['', '0 rows deleted.', '']],
  ['t20m 6', ['commit;'], ['', 'Commit complete.', '']],
  ['t20m 7', ['begin null; end;', '/'], ['', 'PL/SQL procedure successfully completed.', '']],
  ['t20m 8', ['set serveroutput on', "begin dbms_output.put_line('hello'); end;", '/'], ['hello', '', 'PL/SQL procedure successfully completed.', '']],
  ['t20m 9', ["begin raise_application_error(-20001, 'boom'); end;", '/'], ["begin raise_application_error(-20001, 'boom'); end;", '*', 'ERROR at line 1:', 'ORA-20001: boom', 'ORA-06512: at line 1', '', '']],
  ['t20m 10', ['select nosuch from dual;'], ['select nosuch from dual', '       *', 'ERROR at line 1:', 'ORA-00904: "NOSUCH": invalid identifier', '', '']],
  ['t20m 11', ['selec 1 from dual;'], ['SP2-0734: unknown command beginning "selec 1 fr..." - rest of line ignored.']],
  ['t20m 12', ['set feedback off', 'insert into zzm values (2);'], []],
  ['t20m 13', ["begin dbms_output.put_line('hello'); end;", '/'], ['hello']],
  ['t20m 14', ['select nosuch from dual;'], ['select nosuch from dual', '       *', 'ERROR at line 1:', 'ORA-00904: "NOSUCH": invalid identifier', '', '']],
  ['t20m 15', ['set feedback 1', 'drop table zzm;'], ['', 'Table dropped.', '']],
  ['t20m 16', ['rollback;'], ['', 'Rollback complete.', '']],
  ['t20m 17', ['show user'], ['USER is "SYSTEM"']],
  ['t20m 18', ['desc dual'], [' Name' + ' '.repeat(38) + 'Null?    Type', ' ' + '-'.repeat(41) + ' -------- ' + '-'.repeat(28), ' DUMMY' + ' '.repeat(46) + 'VARCHAR2(1)', '']],
  ['t20m 19', ['set timing on', 'select 1 a from dual;'], ['', '         A', '----------', '         1', '', '1 row selected.', '', 'Elapsed: <time>']],
  ['t20m 20', ['set timing off', 'create or replace procedure zzp is begin nosuch; end;', '/'], ['', 'Warning: Procedure created with compilation errors.', '']],
  ['t20m 21', ['drop procedure zzp;'], ['', 'Procedure dropped.', '']],
  ] },
  { name: 't20n', preamble: ['SET TIMING ON'], cases: [
  ['t20n 1', ['select 1 a from dual;'], ['', '         A', '----------', '         1', '', 'Elapsed: <time>']],
  ['t20n 2', ['select 1 a from dual where 1 = 0;'], ['', 'no rows selected', '', 'Elapsed: <time>']],
  ['t20n 3', ['set feedback off', 'select 1 a from dual;'], ['', '         A', '----------', '         1', 'Elapsed: <time>']],
  ['t20n 4', ['select 1 a from dual where 1 = 0;'], ['Elapsed: <time>']],
  ['t20n 5', ['begin null; end;', '/'], ['Elapsed: <time>']],
  ['t20n 6', ['set feedback on', 'create table zzn (a number);'], ['', 'Table created.', '', 'Elapsed: <time>']],
  ['t20n 7', ['drop table zzn;'], ['', 'Table dropped.', '', 'Elapsed: <time>']],
  ['t20n 8', ['select nosuch from dual;'], ['select nosuch from dual', '       *', 'ERROR at line 1:', 'ORA-00904: "NOSUCH": invalid identifier', '', '', 'Elapsed: <time>']],
  ['t20n 9', ['set timing off', 'set pagesize 0', 'select 1 a from dual;'], ['         1', '', '1 row selected.', '']],
  ['t20n 10', ['set feedback 6', 'select 1 a from dual;'], ['         1', '']],
  ['t20n 11', ['select 1 a from dual connect by level <= 6;'], ['         1', '         1', '         1', '         1', '         1', '         1', '', '6 rows selected.', '']],
  ] },
  { name: 't20q', preamble: ['create or replace procedure zzq (a number, b out varchar2) is begin null; end;', '/', 'create or replace function zzf (a number) return number is begin return a; end;', '/', 'create or replace package zzk is procedure p (a number); function f return date; end;', '/'], cases: [
  ['t20q 1', ['desc zzq'], ['PROCEDURE zzq', ' Argument Name' + ' '.repeat(18) + 'Type' + ' '.repeat(20) + 'In/Out Default?', ' ' + '-'.repeat(30) + ' ' + '-'.repeat(23) + ' ------ --------', ' A' + ' '.repeat(30) + 'NUMBER' + ' '.repeat(18) + 'IN', ' B' + ' '.repeat(30) + 'VARCHAR2' + ' '.repeat(16) + 'OUT', '']],
  ['t20q 2', ['desc zzf'], ['FUNCTION zzf RETURNS NUMBER', ' Argument Name' + ' '.repeat(18) + 'Type' + ' '.repeat(20) + 'In/Out Default?', ' ' + '-'.repeat(30) + ' ' + '-'.repeat(23) + ' ------ --------', ' A' + ' '.repeat(30) + 'NUMBER' + ' '.repeat(18) + 'IN', '']],
  ['t20q 3', ['desc zzk'], ['FUNCTION F RETURNS DATE', 'PROCEDURE P', ' Argument Name' + ' '.repeat(18) + 'Type' + ' '.repeat(20) + 'In/Out Default?', ' ' + '-'.repeat(30) + ' ' + '-'.repeat(23) + ' ------ --------', ' A' + ' '.repeat(30) + 'NUMBER' + ' '.repeat(18) + 'IN', '']],
  ['t20q 4', ['desc nosuch'], ['ERROR:', /^ORA-04043: [Oo]bject nosuch does not exist\.?$/, '', '']],
  ] },
];

const ELAPSED = /^Elapsed: \d\d:\d\d:\d\d\.\d\d$/;

describe('SQL*Plus prints the blank lines of Oracle 19c around results, messages and errors', () => {
  const printed = new Map<string, string[]>();

  beforeAll(() => {
    resetAllOracleInstances();
    const server = new LinuxServer('linux-server', 'db', 100, 100);
    for (const capture of CAPTURES) {
      const shell = SqlPlusSubShell.create(server, ['system/oracle']).subShell;
      for (const statement of capture.preamble) shell.processLine(statement);
      for (const [label, statements] of capture.cases) {
        const lines = statements.flatMap(statement => shell.processLine(statement).output.flatMap(line => line.split('\n')));
        printed.set(label, lines.map(line => line.trimEnd().replace(ELAPSED, 'Elapsed: <time>')));
      }
      shell.dispose();
    }
  });

  for (const capture of CAPTURES) {
    for (const [label, statements, expected] of capture.cases) {
      it(`${label}. ${statements.join(' ')}`, () => {
        expect(printed.get(label)).toEqual(expected.map(line => (typeof line === 'string' ? line : expect.stringMatching(line))));
      });
    }
  }
});
