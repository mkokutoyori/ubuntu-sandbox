/**
 * Probe: 19c compiles a PL/SQL block as a whole before running it. Every name of its static SQL
 * and of its own expressions is resolved first; one wrong name refuses the block, nothing of it
 * runs, and all its errors are listed in source order, each followed by the statement it kills.
 *
 * Measured on Oracle 19.9.1 through sqlplus -s (user with CREATE TABLE/PROCEDURE/SEQUENCE).
 * Discriminated against the code before the change: 33 of the 37 cases fail. The two WITNESS cases pass either way, and so do
 * the two missing cursor arguments (OPEN, cursor loop), already refused when the statement ran.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { getOracleDatabase } from '@/terminal/commands/database';

const SETUP = [
  'create user zzq identified by "Zz_12345" quota unlimited on users;',
  'grant create session, create table, create sequence, create procedure to zzq;',
  'conn zzq/"Zz_12345"',
  'create table t1 (a number, b varchar2(10));',
  'create sequence sq;',
];

async function run(server: LinuxServer, typed: readonly string[], logon = '/ as sysdba'): Promise<string[]> {
  server.writeTextFile('/tmp/typed.sql', `${typed.join('\n')}\n`);
  const output = await server.executeCommand(`sqlplus -s ${logon} < /tmp/typed.sql`);
  return output.split('\n').map((line) => line.trimEnd()).filter((line) => line !== '');
}

async function answers(...typed: string[]): Promise<string[]> {
  const server = new LinuxServer('linux-server', 'srv-oracle', 0, 0);
  getOracleDatabase(server.id);
  await run(server, SETUP);
  return run(server, ['set lines 150 pages 50 serveroutput on', ...typed], 'zzq/Zz_12345');
}

async function errorsOf(block: string): Promise<string[]> {
  const lines = await answers(block, '/');
  return lines.slice(lines.findIndex((line) => line.startsWith('ERROR at line')) + 1);
}

const at = (line: number, column: number): string => `ORA-06550: line ${line}, column ${column}:`;
const refused = (line: number, column: number, text: string, statement: number, statementLine = line, kind = 'SQL Statement'): string[] => [
  at(line, column), text, at(statementLine, statement), `PL/SQL: ${kind} ignored`,
];
const ABSENT = 'PL/SQL: ORA-00942: table or view does not exist';
const invalid = (name: string): string => `PL/SQL: ORA-00904: ${name}: invalid identifier`;
const mustBeDeclared = (name: string): string => `PLS-00201: identifier '${name}' must be declared`;

const CASES: ReadonlyArray<readonly [string, string, readonly string[]]> = [
  ['a wrong assignment, then a wrong value', 'begin insert into t1 (a) values (1);\nupdate t1 set zz=1; delete from t1 where nn=1; end;', [...refused(2, 15, invalid('"ZZ"'), 1), ...refused(2, 42, invalid('"NN"'), 21)]],
  ['a cursor loop', 'begin for r in (select a, t.zz from t1 t) loop null; end loop; end;', refused(1, 27, invalid('"T"."ZZ"'), 17)],
  ['a SELECT without INTO on a missing table', 'begin select x from nowhere; end;', refused(1, 21, 'PL/SQL: ORA-00942: table or view does not exist', 7)],
  ['a SELECT without INTO of a wrong column', 'begin select zork from t1; end;', refused(1, 14, invalid('"ZORK"'), 7)],
  ['OPEN without the argument of the cursor', 'declare cursor c(p number) is select * from t1; begin open c; end;', refused(1, 55, "PLS-00306: wrong number or types of arguments in call to 'C'", 55)],
  ['OPEN with an argument too many', 'declare cursor c(p number) is select * from t1; begin open c(1,2); end;', refused(1, 60, "PLS-00306: wrong number or types of arguments in call to 'C'", 55)],
  ['a loop over a cursor without its argument', 'declare cursor c(p number) is select * from t1; begin for r in c loop null; end loop; end;', refused(1, 64, "PLS-00306: wrong number or types of arguments in call to 'C'", 55, 1, 'Statement')],
  ['undeclared cursors', 'declare c sys_refcursor; begin fetch c into id; close cc; open cd; end;', [...refused(1, 45, mustBeDeclared('ID'), 32), ...refused(1, 55, mustBeDeclared('CC'), 49), ...refused(1, 64, mustBeDeclared('CD'), 59)]],
  ['a function of SQL only', 'declare v number; begin v := decode(1,1,2); end;', refused(1, 30, "PLS-00204: function or pseudo-column 'DECODE' may be used inside a SQL statement only", 25, 1, 'Statement')],
  ['a SQL function absent from PL/SQL', 'declare v varchar2(10); begin v := nvl2(1,2,3); end;', refused(1, 36, mustBeDeclared('NVL2'), 31, 1, 'Statement')],
  ['EXIT outside a loop', 'begin exit when a > 1; end;', refused(1, 7, 'PLS-00376: illegal EXIT/CONTINUE statement; it must appear inside a loop', 7, 1, 'Statement')],
  ['RETURN with a value', 'begin return 1; end;', refused(1, 7, 'PLS-00372: In a procedure, RETURN statement cannot contain an expression', 7, 1, 'Statement')],
  ['a SELECT without INTO', 'begin select a from t1; end;', [at(1, 7), 'PLS-00428: an INTO clause is expected in this SELECT statement']],
  ['a WITH without INTO', 'begin with q as (select a from t1) select a from q; end;', [at(1, 7), 'PLS-00428: an INTO clause is expected in this SELECT statement']],
  ['too many values', 'begin insert into t1 values (1,2,3); end;', refused(1, 19, 'PL/SQL: ORA-00913: too many values', 7)],
  ['not enough values for a column list', 'begin insert into t1 (a,b) values (1); end;', refused(1, 28, 'PL/SQL: ORA-00947: not enough values', 7)],
  ['not enough values for the table', 'begin insert into t1 select a from t1; end;', refused(1, 19, 'PL/SQL: ORA-00947: not enough values', 7)],
  ['a column among the values', "begin insert into t1 values (a, 'x'); end;", refused(1, 30, 'PL/SQL: ORA-00984: column not allowed here', 7)],
  ['a MERGE and a LOCK on a missing table', 'begin merge into nope n using t1 on (n.a=t1.a) when matched then update set n.b=1; lock table nope in exclusive mode; end;', [...refused(1, 18, ABSENT, 7), ...refused(1, 95, ABSENT, 84)]],
  ['a block inside a block, its handler does not catch it', "begin begin insert into nope values (1); exception when others then dbms_output.put_line('caught'); end; end;", refused(1, 25, ABSENT, 13)],
  ['a missing sequence in SQL', 'begin insert into t1 (a) values (sq.nextval); insert into t1 (a) values (zq.nextval); end;', refused(1, 74, 'PL/SQL: ORA-02289: sequence does not exist', 47)],
  ['a missing sequence in an expression', 'declare n number; begin n := nosq.nextval; end;', refused(1, 30, mustBeDeclared('NOSQ.NEXTVAL'), 25, 1, 'Statement')],
  ['an INTO target nobody declared', 'begin\n  if 1=1 then\n    select a into b from t1;\n  end if;\nend;', [at(3, 19), mustBeDeclared('B'), at(3, 21), 'PL/SQL: ORA-00904: : invalid identifier', at(3, 5), 'PL/SQL: SQL Statement ignored']],
  ['more columns than INTO targets', 'declare n number; begin select a, b into n from t1; end;', refused(1, 44, 'PL/SQL: ORA-00947: not enough values', 25)],
  ['fewer columns than INTO targets', 'declare n number; m number; begin select a into n, m from t1; end;', refused(1, 54, 'PL/SQL: ORA-00913: too many values', 35)],
  ['a subquery, a function, a table hidden by its alias', 'declare n number; begin update t1 set a = (select max(x) from t1); select nofn(a) into n from t1; select u.a into n from t1 u where t1.a=1; end;', [...refused(1, 55, invalid('"X"'), 25), ...refused(1, 75, invalid('"NOFN"'), 68), ...refused(1, 133, invalid('"T1"."A"'), 99)]],
  ['a table of SYS the user cannot read', 'declare n number; begin select count(*) into n from sys.obj$; end;', refused(1, 57, ABSENT, 25)],
  ['the type of a missing table ignores the item and goes on', 'declare v nope.x%type; w nope2.y%type; begin insert into nope3 values (1); end;', [...refused(1, 11, mustBeDeclared('NOPE.X'), 11, 1, 'Item'), ...refused(1, 26, mustBeDeclared('NOPE2.Y'), 26, 1, 'Item'), ...refused(1, 58, ABSENT, 46)]],
  ['the type of a missing column', 'declare v t1.zz%type; begin null; end;', refused(1, 14, "PLS-00302: component 'ZZ' must be declared", 11, 1, 'Item')],
  ['a cursor declared before the wrong type is still reported', 'declare cursor c is select x from nope; v nope.x%type; begin open c; end;', [...refused(1, 35, ABSENT, 21), ...refused(1, 43, mustBeDeclared('NOPE.X'), 43, 1, 'Item')]],
  ['the fields of a record', 'declare r t1%rowtype; n number; begin r.a := 1; r.zz := 2; n := r.yy; end;', [...refused(1, 51, "PLS-00302: component 'ZZ' must be declared", 49, 1, 'Statement'), ...refused(1, 67, "PLS-00302: component 'YY' must be declared", 60, 1, 'Statement')]],
  ['names of the expressions, one error for each statement', 'declare n number; begin n := zork + zork3; n := abs(zork4); dbms_output.put_line(zork5); end;', [...refused(1, 30, mustBeDeclared('ZORK'), 25, 1, 'Statement'), ...refused(1, 53, mustBeDeclared('ZORK4'), 44, 1, 'Statement'), ...refused(1, 82, mustBeDeclared('ZORK5'), 61, 1, 'Statement')]],
  ['calls to packages', "begin zork.p(1); dbms_output.nope('x'); end;", [...refused(1, 7, mustBeDeclared('ZORK.P'), 7, 1, 'Statement'), ...refused(1, 30, "PLS-00302: component 'NOPE' must be declared", 18, 1, 'Statement')]],
];

describe('a PL/SQL block is checked as a whole before it runs', () => {
  it('WITNESS: a correct block runs, a dynamic statement is checked only when it runs', async () => {
    expect(await answers('declare a number := 3; begin insert into t1 values (a, \'x\'); update t1 set b=\'q\' where a=a; dbms_output.put_line(sql%rowcount); end;', '/')).toEqual(['1', 'PL/SQL procedure successfully completed.']);
    expect((await answers("begin execute immediate 'insert into nope values (1)'; end;", '/')).slice(-2)).toEqual(['ORA-00942: table or view does not exist', 'ORA-06512: at line 1']);
  });

  it('WITNESS: a SQL*Plus bind variable, a collection function and a supplied collection type are declared names', async () => {
    const lines = await answers('variable v number', 'exec :v := 4', 'print v', 'set serveroutput on',
      'declare type nt is table of number; a nt := nt(1,2); r sys.odcinumberlist := sys.odcinumberlist(1); begin dbms_output.put_line(cardinality(a)||r.count); end;', '/');
    expect(lines.map((line) => line.trim())).toEqual(expect.arrayContaining(['4', '21']));
    expect(lines.join('\n')).not.toContain('ERROR');
  });

  it('nothing of a refused block runs', async () => {
    const lines = await answers("begin dbms_output.put_line('first'); insert into t1 values (1,'x'); zork(1); end;", '/', 'select count(*) from t1;');
    expect(lines).not.toContain('first');
    expect(lines).toEqual(expect.arrayContaining(refused(1, 69, mustBeDeclared('ZORK'), 69, 1, 'Statement')));
    expect(lines[lines.length - 1].trim()).toBe('0');
  });

  it.each(CASES)('%s', async (_name, block, expected) => {
    expect(await errorsOf(block)).toEqual(expected);
  });

  it('SHOW ERRORS lists the same faults for a stored procedure', async () => {
    const shown = async (source: string): Promise<string[]> => {
      const lines = await answers(source, '/', 'show errors');
      return lines.slice(lines.findIndex((line) => line.startsWith('--------')) + 1).map((line) => line.replace(/\s+/g, ' '));
    };
    expect(await shown('create procedure pp is v nope.x%type; w t1.zz%type; begin insert into nope values (1); end;')).toEqual([
      '1/19 PL/SQL: Item ignored', "1/19 PLS-00201: identifier 'NOPE.X' must be declared", '1/34 PL/SQL: Item ignored', "1/37 PLS-00302: component 'ZZ' must be declared",
      '1/52 PL/SQL: SQL Statement ignored', '1/64 PL/SQL: ORA-00942: table or view does not exist',
    ]);
    expect(await shown('create procedure p2 is r t1%rowtype; begin r.zz := 1; insert into t1 values (zork); end;')).toEqual([
      '1/37 PL/SQL: Statement ignored', "1/39 PLS-00302: component 'ZZ' must be declared", '1/48 PL/SQL: SQL Statement ignored', '1/60 PL/SQL: ORA-00947: not enough values',
    ]);
    expect(await shown('create procedure p3 is n number; begin select a into bb from t1; begin insert into nope values (1); end; end;')).toEqual([
      '1/33 PL/SQL: SQL Statement ignored', "1/47 PLS-00201: identifier 'BB' must be declared", '1/50 PL/SQL: ORA-00904: : invalid identifier', '1/65 PL/SQL: SQL Statement ignored', '1/77 PL/SQL: ORA-00942: table or view does not exist',
    ]);
  });
});
