/**
 * Probe - a quoted name keeps its case and is another object than the unquoted one, measured on ora19x (19.9.1) with four scripts
 * (DDL, DML, PL/SQL units, users, SQL*Plus COLUMN / BREAK, segment creation, width of a DATE column).
 *
 * The simulator upper-cased every name: `"Zz"` and `zz` were one table, `"aB"` and `AB` one column. An INSERT that a constraint or
 * a trigger refuses still creates the segment of the table. The width of a DATE column counts the names of months and days in bytes
 * of the client character set (18 for DD-MON-RR in AL32UTF8, 15 in UTF8, 9 in an 8-bit one).
 *
 * Discriminated with `git stash push -- src/database src/terminal`: 15 of the 18 cases fail. The WITNESS and the two 8-bit widths (US7ASCII,
 * WE8ISO8859P1) pass either way.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { getOracleDatabase } from '@/terminal/commands/database';

const SETUP = [
  'set lines 150 pages 50 serveroutput on',
  'create user zzq identified by "Zz_12345" quota unlimited on users;',
  'grant create session, create table, create view, create sequence, create procedure, create trigger to zzq;',
  'conn zzq/"Zz_12345"',
  'create table "Zz" ("aB" number primary key, ab varchar2(10));',
  'create table zz (x number);',
  "insert into \"Zz\" values (1,'u');",
];

async function run(server: LinuxServer, typed: readonly string[], logon = '/ as sysdba', characterSet = 'US7ASCII'): Promise<string[]> {
  server.writeTextFile('/tmp/typed.sql', `${typed.join('\n')}\n`);
  const output = await server.executeCommand(`NLS_LANG=AMERICAN_AMERICA.${characterSet} sqlplus -s ${logon} < /tmp/typed.sql`);
  return output.split('\n').map((line) => line.trimEnd()).filter((line) => line !== '');
}

function oracleServer(): LinuxServer {
  const server = new LinuxServer('linux-server', 'srv-oracle', 0, 0);
  getOracleDatabase(server.id);
  return server;
}

async function answers(...typed: string[]): Promise<string[]> {
  const server = oracleServer();
  await run(server, SETUP);
  return run(server, ['set lines 150 pages 50 serveroutput on', ...typed], 'zzq/Zz_12345');
}

const cells = (line: string): string[] => line.trim().split(/\s+/);

describe('quoted names of objects and columns are case-sensitive', () => {
  it('WITNESS: unquoted names answer whatever their case', async () => {
    expect((await answers('insert into ZZ (X) values (4);', 'select x from Zz;')).slice(-1).map(cells)).toEqual([['4']]);
  });

  it('two tables and two columns that differ only by their case stay apart', async () => {
    const lines = await answers('select "aB", ab from "Zz";', 'select count(*) from zz;', 'select table_name from user_tables order by 1;');
    expect(cells(lines[0])).toEqual(['aB', 'AB']);
    expect(cells(lines[2])).toEqual(['1', 'u']);
    expect(cells(lines[5])).toEqual(['0']);
    expect(lines.slice(-2)).toEqual(['ZZ', 'Zz']);
  });

  it('a name of another case is refused at its place, with the case it was typed in', async () => {
    expect(await answers('select * from "zz";', 'select "AB", "ab" from "Zz";', 'insert into "Zz" (Ab, "Ab") values (1,2);')).toEqual([
      'select * from "zz"', '              *', 'ERROR at line 1:', 'ORA-00942: table or view does not exist',
      'select "AB", "ab" from "Zz"', '             *', 'ERROR at line 1:', 'ORA-00904: "ab": invalid identifier',
      'insert into "Zz" (Ab, "Ab") values (1,2)', '                      *', 'ERROR at line 1:', 'ORA-00904: "Ab": invalid identifier',
    ]);
  });

  it('the dictionary, DESCRIBE and GET_DDL give the name as written', async () => {
    const lines = await answers("select column_name from user_tab_columns where table_name='Zz' order by column_id;", 'desc "Zz"', 'desc "zz"', 'set long 60', "select dbms_metadata.get_ddl('TABLE','Zz') d from dual;");
    expect(lines.slice(2, 4)).toEqual(['aB', 'AB']);
    expect(lines.filter((line) => /^ (?:aB|AB) /.test(line)).map(cells)).toEqual([['aB', 'NOT', 'NULL', 'NUMBER'], ['AB', 'VARCHAR2(10)']]);
    expect(lines).toContain('ORA-04043: object "zz" does not exist');
    expect(lines).toEqual(expect.arrayContaining(['  CREATE TABLE "ZZQ"."Zz"', '   (\t"aB" NUMBER,']));
  });

  it('PL/SQL units, their parameters and their variables follow the same rule', async () => {
    const lines = await answers(
      'create procedure "pR" ("p1" number) is "v" number; begin select "aB" into "v" from "Zz" where "aB"="p1"; dbms_output.put_line(\'v=\'||"v"); end;', '/',
      'exec "pR"(1)', 'exec pr(1)', 'declare "Var" number := 2; var number := 5; begin dbms_output.put_line("Var"||var); end;', '/', 'select object_name from user_procedures;');
    expect(lines).toContain('v=1');
    expect(lines).toContain("PLS-00201: identifier 'PR' must be declared");
    expect(lines).toContain('25');
    expect(lines[lines.length - 1]).toBe('pR');
  });

  it('a trigger reads a quoted column of the row', async () => {
    const lines = await answers('create table "Pp" ("Nom" varchar2(5));', 'create trigger "tR" before insert on "Pp" for each row begin :new."Nom" := upper(:new."Nom"); end;', '/',
      "insert into \"Pp\" values ('bob');", 'select "Nom" from "Pp";', 'select trigger_name from user_triggers;');
    expect(lines[1]).toBe('Trigger created.');
    expect(lines).toContain('BOB');
    expect(lines[lines.length - 1]).toBe('tR');
  });

  it('a quoted function heads its column in upper case, a quoted alias of a table is accepted', async () => {
    const lines = await answers('create function "fN" ("P" number) return number is begin return "P"+1; end;', '/', 'select "fN"(3) from dual;', 'select "x"."aB" from "Zz" "x" where "x"."aB"=1;', 'select "x"."aB" from "Zz" "x" where "X"."aB"=1;');
    expect(cells(lines[1])).toEqual(['"FN"(3)']);
    expect(lines.slice(4, 7).map(cells)).toEqual([['aB'], ['----------'], ['1']]);
    expect(lines.slice(-4)).toEqual(['select "x"."aB" from "Zz" "x" where "X"."aB"=1', '                                    *', 'ERROR at line 1:', 'ORA-00904: "X"."aB": invalid identifier']);
  });

  it('a user created with quotes connects with quotes only', async () => {
    const server = oracleServer();
    await run(server, ['create user "Bob" identified by "Bob_12345";', 'grant create session to "Bob";']);
    expect(await run(server, ['conn bob/"Bob_12345"', 'conn "Bob"/"Bob_12345"', 'show user', "select username from all_users where upper(username)='BOB';"])).toEqual([
      'ERROR:', 'ORA-01017: invalid username/password; logon denied', 'Warning: You are no longer connected to ORACLE.', 'USER is "Bob"', 'USERNAME', expect.stringMatching(/^-+$/), 'Bob',
    ]);
  });

  it('the program packages read a quoted name in their argument', async () => {
    const lines = await answers("exec dbms_stats.gather_table_stats(user,'\"Zz\"')", "select table_name, num_rows from user_tables where num_rows is not null;", "exec dbms_stats.gather_table_stats(user,'\"zZ\"')");
    expect(lines[0]).toBe('PL/SQL procedure successfully completed.');
    expect(cells(lines[3])).toEqual(['Zz', '1']);
    expect(lines).toContain('ORA-20000: Unable to analyze TABLE "ZZQ"."zZ", insufficient privileges or does not exist');
  });

  it('Data Pump, SQL*Loader and RMAN name the table as written, the alert log the tablespace', async () => {
    const server = oracleServer();
    await run(server, [...SETUP, 'commit;', 'conn / as sysdba', 'grant dba to zzq;', "create directory zd as '/tmp';", "create tablespace \"Ts\" datafile '/u01/app/oracle/oradata/ts.dbf' size 5m;"]);
    expect(await server.executeCommand("expdp zzq/Zz_12345 directory=zd dumpfile=z.dmp tables='\"Zz\"' 2>&1")).toMatch(/exported "ZZQ"\."Zz" .* 1 rows/);
    expect(await server.executeCommand("impdp zzq/Zz_12345 directory=zd dumpfile=z.dmp 'remap_table=\"Zz\":\"Yy\"' 2>&1")).toMatch(/imported "ZZQ"\."Yy" .* 1 rows/);
    server.writeTextFile('/tmp/l.ctl', 'load data\ninfile *\nappend into table "Zz"\nfields terminated by ","\n("aB", ab)\nbegindata\n7,a\n');
    expect(await server.executeCommand('sqlldr zzq/Zz_12345 control=/tmp/l.ctl')).toContain('Table "Zz":\n  1 Row successfully loaded.');
    server.writeTextFile('/tmp/r.rman', 'select "aB" from zzq."Yy";\nbackup tablespace "Ts";\nreport schema;\n');
    const rman = await server.executeCommand('rman target / < /tmp/r.rman');
    expect(rman).toMatch(/^\s+aB$/m);
    expect(rman).toMatch(/Finished backup at/);
    expect(rman).toMatch(/^\d+\s+5\s+Ts\s+NO\s+\/u01/m);
    expect(await server.executeCommand('cat /u01/app/oracle/diag/rdbms/orcl/ORCL/trace/alert_ORCL.log')).toContain('create tablespace "Ts"');
  });

  it('SQL*Plus reads COLUMN names without their quotes and shows them as typed', async () => {
    const server = oracleServer();
    expect(await run(server, ['column "Id" format 99', 'select 1 "Id", 2 id from dual;', 'column id', 'column "with space" format a5', "select 'abcdefgh' \"with space\" from dual;", 'break on "Id"', 'break'])).toEqual([
      ' Id  ID', '--- ---', '  1   2', 'COLUMN   Id ON', 'FORMAT   99', 'with', '-----', 'abcde', 'fgh', 'break on Id nodup',
    ].map((line) => (/^(?:COLUMN|FORMAT)/.test(line) ? expect.stringMatching(new RegExp(`^${line.replace(/ +/, '\\s+')}$`)) : line)));
  });

  it('an INSERT refused by a constraint has created the segment, one refused at parse time has not', async () => {
    const lines = await answers('create table f1 (x number constraint f1c check (x>5));', 'create table f2 (x number);', 'create table f3 (x number);', 'insert into f1 values (1);', 'insert into f2 select 1 from dual where 1=2;', 'insert into f3 (y) values (1);',
      "select table_name, segment_created from user_tables where table_name like 'F_' order by 1;");
    expect(lines.slice(-3).map(cells)).toEqual([['F1', 'YES'], ['F2', 'YES'], ['F3', 'NO']]);
  });

  it('CREATE TABLE AS SELECT copies a declared NOT NULL, not the one of a primary key', async () => {
    const lines = await answers('create table s1 (a number primary key, b number not null);', 'create table c1 as select a x, b from s1;', 'desc c1');
    expect(lines.slice(-2).map(cells)).toEqual([['X', 'NUMBER'], ['B', 'NOT', 'NULL', 'NUMBER']]);
  });

  it.each([['US7ASCII', 9], ['WE8ISO8859P1', 9], ['ZHS16GBK', 12], ['UTF8', 15], ['AL32UTF8', 18]])('a DATE column of a %s client is %i wide', async (characterSet, width) => {
    const lines = await run(oracleServer(), ['select sysdate "a longer heading" from dual;'], '/ as sysdba', characterSet);
    expect(lines[1]).toBe('-'.repeat(width));
  });
});
