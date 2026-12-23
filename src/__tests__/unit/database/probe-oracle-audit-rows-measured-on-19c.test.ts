/**
 * What the audit trails of Oracle hold, measured on a 19c 19.9 non-CDB (mixed mode, scripts typed in SQL*Plus on the reference and
 * compared line by line): SYS and the administrative logons, one row per table touched, refusals, grants, fine-grained policies,
 * policies on roles, GRANT ... IDENTIFIED BY.
 *
 * 17 of the 18 cases fail before the fix. The one that passes either way is non-regression: 'OBJ_PRIVILEGE is the string of 32 flags
 * of 19c' (the view built the same string from a list of names, it now shows the one the executor stores).
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetAllOracleInstances } from '@/terminal/commands/database';

const SYS = '/ as sysdba';
const AUD_FILES = '/u01/app/oracle/admin/ORCL/adump';

let server: LinuxServer;

const sql = (logon: string, ...lines: string[]): Promise<string> => server.executeCommand(
  `su - oracle -c "sqlplus -s ${logon}" <<'E'\nset lines 900 pages 0 trims on feed off\n${lines.join('\n')}\nE`);

const rows = async (query: string): Promise<string[]> =>
  (await sql(SYS, query)).split('\n').map(line => line.trim()).filter(line => line !== '' && line !== 'no rows selected');

const unified = (where: string): Promise<string[]> => rows(
  `select dbusername||'|'||action_name||'|'||object_name||'|'||return_code||'|'||system_privilege_used||'|'||unified_audit_policies from unified_audit_trail where ${where} order by event_timestamp, entry_id;`);

const classic = (where: string): Promise<string[]> => rows(
  `select action_name||'|'||obj_name||'|'||returncode from dba_audit_trail where ${where} order by sessionid, entryid;`);

const fineGrained = (): Promise<string[]> => rows(
  "select policy_name||'|'||object_name||'|'||statement_type||'|'||regexp_substr(sql_text, '/\\*.*?\\*/') from dba_fga_audit_trail order by entryid;");

beforeEach(async () => {
  resetAllOracleInstances();
  server = new LinuxServer('linux-server', 'ORA');
  await server.executeCommand('echo exit | sqlplus -s / as sysdba');
  await sql(SYS, 'create user u8 identified by u8 quota unlimited on users;', 'create user u9 identified by u9 quota unlimited on users;',
    'grant create session, create table, create view, create synonym to u8, u9;', 'create table u9.t (a number, b number);', 'create table u9.u (a number);',
    'insert into u9.t values (1, 10);', 'insert into u9.u values (1);', 'commit;', 'create view u9.v as select a from u9.t;',
    'create public synonym pt for u9.t;', 'grant select, insert, update, delete on u9.t to u8;', 'grant select on u9.u to u8;', 'grant select on u9.v to u8;');
});

describe('SYS and the traditional audit', () => {
  it('no AUDIT option writes a statement or a logon of SYS in DBA_AUDIT_TRAIL, an ordinary user is written', async () => {
    await sql(SYS, 'audit table;', 'audit session;', 'audit select on u9.t;');
    await sql(SYS, 'create table s1 (a number);', 'select a from u9.t;');
    await sql('u8/u8', 'create table s2 (a number);', 'select a from u9.t;');
    expect(await classic("username = 'SYS'")).toEqual([]);
    expect(await classic("username = 'U8' and action_name <> 'LOGOFF'")).toEqual(['LOGON||0', 'CREATE TABLE|S2|0', 'SELECT|T|0']);
  });

  it('the operating system trail names the block and the CALL of SYS, and masks the passwords', async () => {
    await sql(SYS, 'create user u7 identified by VerySecret1;', 'begin null; end;', '/', 'savepoint a;');
    const files = await server.executeCommand(`cat ${AUD_FILES}/*.aud`);
    expect(files).toContain("create user u7 identified by *");
    expect(files).not.toContain('VerySecret1');
    expect(files).toContain("'begin null; end;");
  });
});

describe('the rows of the unified trail', () => {
  it('a statement of SYS is written with SYSDBA and the privilege ORA_SECURECONFIG watches', async () => {
    await sql(SYS, 'create user u7 identified by u7;', 'drop user u7;');
    expect(await unified("object_name = 'U7'")).toEqual([
      'SYS|CREATE USER|U7|0|SYSDBA, CREATE USER|ORA_SECURECONFIG', 'SYS|DROP USER|U7|0|SYSDBA, DROP USER|ORA_SECURECONFIG',
    ]);
  });

  it('the trail of a new database holds no fine-grained, Database Vault or separation-of-duties row', async () => {
    await sql(SYS, 'grant select any table, create any directory to u8;');
    expect(await rows('select distinct audit_type from unified_audit_trail;')).toEqual(['Standard']);
  });

  it('one row per table: the base table then the view, the reads then the UPDATE target, the self-join twice', async () => {
    await sql(SYS, 'create audit policy pa actions select, update, insert;', 'audit policy pa by u8;');
    await sql('u8/u8', 'select a from u9.v;', 'update u9.t set b = 1 where a in (select a from u9.u);', 'select x.a from u9.t x, u9.t y;');
    expect(await unified("unified_audit_policies = 'PA' and object_name <> 'DUAL'")).toEqual([
      'U8|SELECT|T|0||PA', 'U8|SELECT|V|0||PA', 'U8|SELECT|U|0||PA', 'U8|UPDATE|T|0||PA', 'U8|SELECT|T|0||PA', 'U8|SELECT|T|0||PA',
    ]);
  });

  it('a session keeps the policies enabled when it logged on', async () => {
    await sql('u8/u8', 'select 1 from dual;');
    await sql(SYS, 'create audit policy pk actions create table;', 'audit policy pk;', 'create table k1 (a number);');
    await sql(SYS, 'create table k2 (a number);');
    expect(await unified("unified_audit_policies = 'PK'")).toEqual(['SYS|CREATE TABLE|K2|0|SYSDBA, CREATE TABLE|PK']);
  });

  it('SYS on its own objects shows the CREATE privilege, and SYSDBA alone for the rest', async () => {
    await sql(SYS, 'create audit policy ps actions all;', 'audit policy ps by sys;');
    await sql(SYS, 'create table k2 (a number);', 'create view kv as select a from k2;', 'create sequence ks;', 'create index ki on k2 (a);', 'alter table k2 add (b number);',
      'drop index ki;', 'drop view kv;', 'drop sequence ks;', 'create synonym kk for k2;', 'drop synonym kk;', 'create or replace procedure kp as begin null; end;', '/',
      'drop procedure kp;', 'truncate table k2;', 'drop table k2 purge;');
    const written = await rows("select action_name||'|'||object_name||'|'||system_privilege_used from unified_audit_trail where dbusername = 'SYS' and object_name like 'K%' order by event_timestamp, entry_id;");
    expect(written).toEqual([
      'CREATE TABLE|K2|SYSDBA, CREATE TABLE', 'CREATE VIEW|KV|SYSDBA, CREATE VIEW', 'CREATE SEQUENCE|KS|SYSDBA, CREATE SEQUENCE', 'CREATE INDEX|KI|SYSDBA, CREATE ANY INDEX',
      'ALTER TABLE|K2|SYSDBA', 'DROP INDEX|KI|SYSDBA', 'DROP VIEW|KV|SYSDBA', 'DROP SEQUENCE|KS|SYSDBA', 'CREATE SYNONYM|KK|SYSDBA, CREATE SYNONYM', 'DROP SYNONYM|KK|SYSDBA',
      'CREATE PROCEDURE|KP|SYSDBA, CREATE PROCEDURE', 'DROP PROCEDURE|KP|SYSDBA', 'TRUNCATE TABLE|K2|SYSDBA', 'DROP TABLE|K2|SYSDBA',
    ]);
  });

  it('a refusal on an existing table is 2004 in both trails, a missing table is written by neither', async () => {
    await sql(SYS, 'create table u9.hidden (a number);', 'create audit policy pr actions select;', 'audit policy pr by u8;', 'audit select table by u8;');
    const screen = await sql('u8/u8', 'select * from u9.hidden;', 'select * from u9.nosuch;');
    expect(screen.match(/ORA-00942/g)).toHaveLength(2);
    expect(await unified("unified_audit_policies = 'PR' and object_name <> 'DUAL'")).toEqual(['U8|SELECT|HIDDEN|2004||PR']);
    expect(await classic("username = 'U8' and obj_name <> 'DUAL'")).toEqual(['SELECT|HIDDEN|2004']);
  });

  it('AUDIT writes a row per option, the first one with the privilege; the audit of an object by SYS writes none', async () => {
    await sql(SYS, 'audit select table, delete table by u9;', 'audit select, delete on u9.t;');
    expect(await rows("select audit_option||'|'||target_user||'|'||system_privilege_used||'|'||unified_audit_policies from unified_audit_trail where action_name = 'AUDIT' order by entry_id;"))
      .toEqual(['SELECT TABLE|U9|SYSDBA, AUDIT SYSTEM|ORA_SECURECONFIG', 'DELETE TABLE|U9|SYSDBA|']);
  });

  it('a policy on a role follows the privileges the role carries, whoever uses them', async () => {
    await sql(SYS, 'create role rr;', 'grant select any table to rr;', 'create table u9.z (a number);', 'create user u6 identified by u6;',
      'grant create session, select any table to u6;', 'create audit policy pl roles rr;', 'audit policy pl;');
    await sql(SYS, 'select * from u9.z;');
    await sql('u6/u6', 'select * from u9.z;');
    expect(await unified("unified_audit_policies = 'PL'")).toEqual(['U6|SELECT|Z|0|SELECT ANY TABLE|PL']);
  });

  it('OBJ_PRIVILEGE is the string of 32 flags of 19c', async () => {
    await sql(SYS, 'audit grant table by u9;');
    await sql('u9/u9', 'grant select, update on t to system;');
    expect(await rows("select obj_privilege from dba_audit_trail where username = 'U9' and action_name = 'GRANT OBJECT';")).toEqual(['-'.repeat(9) + 'YY' + '-'.repeat(21)]);
  });
});

describe('CREATE INDEX on the table of another user', () => {
  it('asks for INDEX on the table or CREATE ANY INDEX', async () => {
    await sql(SYS, 'create table u9.i (a number);', 'grant index on u9.i to u8;', 'create table u9.none (a number);');
    expect(await sql('u8/u8', 'create index u9.x1 on u9.none(a);')).toContain('ORA-00942: table or view does not exist');
    expect(await sql('u8/u8', 'create index u9.x2 on u9.u(a);')).toContain('ORA-01031: insufficient privileges');
    await sql(SYS, 'grant create any index to u8;');
    expect(await sql('u8/u8', 'set feed on', 'create index u9.x3 on u9.u(a);')).toContain('Index created.');
  });
});

describe('fine-grained policies', () => {
  const policy = (name: string, object: string, extra = ''): string => `exec dbms_fga.add_policy('U9', '${object}', '${name}'${extra});`;
  const ALL = ", statement_types => 'SELECT,INSERT,UPDATE,DELETE'";

  it('SYS is never written; synonyms, views, joins, subqueries and CREATE TABLE AS are', async () => {
    await sql(SYS, policy('FT', 'T', ALL), policy('FU', 'U'), policy('FV', 'V'), 'select /*0*/ a from u9.t;');
    await sql('u8/u8', 'select /*1*/ a from pt;', 'select /*2*/ a from u9.v;', 'select /*3*/ t.a from u9.t, u9.u where t.a = u.a;',
      'update /*5*/ u9.t set a = 1 where a in (select a from u9.u);', 'insert /*8*/ into u9.t select a, a from u9.t;',
      'select /*B*/ t1.a from u9.t t1, u9.t t2;', 'explain plan for select /*D*/ a from u9.t;', 'create table y as select /*F*/ a from u9.t;');
    expect(await fineGrained()).toEqual([
      'FT|T|SELECT|/*1*/', 'FT|T|SELECT|/*2*/', 'FV|V|SELECT|/*2*/', 'FT|T|SELECT|/*3*/', 'FU|U|SELECT|/*3*/', 'FU|U|SELECT|/*5*/', 'FT|T|UPDATE|/*5*/',
      'FT|T|SELECT|/*8*/', 'FT|T|INSERT|/*8*/', 'FT|T|SELECT|/*B*/', 'FT|T|SELECT|/*F*/',
    ]);
  });

  it('MERGE is written by what it did; a condition makes it ORA-28138', async () => {
    await sql(SYS, policy('FT', 'T', ALL));
    await sql('u8/u8', 'merge /*1*/ into u9.t using u9.u on (t.a = u.a + 5) when matched then update set t.b = 2 when not matched then insert values (6, 1);',
      'merge /*2*/ into u9.t using u9.u on (t.a = u.a + 5) when matched then update set t.b = 2 when not matched then insert values (6, 1);',
      'merge /*3*/ into u9.t using u9.u on (t.a = 99) when matched then update set t.b = 2;');
    expect(await fineGrained()).toEqual(['FT|T|INSERT|/*1*/', 'FT|T|UPDATE|/*2*/']);
    await sql(SYS, policy('FC', 'T', `, audit_condition => 'B > 50'${ALL}`));
    expect(await sql('u8/u8', 'merge into u9.t using u9.u on (t.a = u.a) when matched then update set t.b = 2;')).toContain('*\nERROR at line 1:\nORA-28138: Error in Policy Predicate');
  });

  it('the condition reads the rows an INSERT SELECT adds and the values an UPDATE leaves', async () => {
    await sql(SYS, policy('FC', 'T', `, audit_condition => 'B > 50'${ALL}`));
    await sql('u8/u8', 'insert /*7*/ into u9.t select a, 60 from u9.u;', 'insert /*8*/ into u9.t select a, 10 from u9.u;', 'delete /*9*/ from u9.t where b = 10;',
      'update /*B*/ u9.t set b = 1 where b = 60;', 'update /*C*/ u9.t set b = 70 where b = 1;', 'update /*D*/ u9.t set b = 2 where b = 1;');
    expect(await fineGrained()).toEqual(['FC|T|INSERT|/*7*/', 'FC|T|UPDATE|/*B*/', 'FC|T|UPDATE|/*C*/']);
  });
});

describe('GRANT ... IDENTIFIED BY', () => {
  it('creates the account or changes its password, and the trail says which', async () => {
    await sql(SYS, 'grant create session to n1 identified by first;', 'grant create session to n1, n2 identified by second, other;');
    expect(await sql('n1/second', 'show user')).toContain('USER is "N1"');
    expect(await sql('n2/other', 'show user')).toContain('USER is "N2"');
    expect((await unified("sql_text like 'grant create session to n1%'")).map(row => row.split('|').slice(1, 5).join('|'))).toEqual([
      'CREATE USER|N1|0|SYSDBA, CREATE USER', 'GRANT||0|SYSDBA', 'ALTER USER|N1|0|SYSDBA, ALTER USER, CREATE USER', 'CREATE USER|N2|0|SYSDBA', 'GRANT||0|SYSDBA',
    ]);
  });

  it('counts the passwords, refuses a role and an object privilege', async () => {
    await sql(SYS, 'create role r1;');
    expect(await sql(SYS, 'grant create session to n3, n4 identified by x;')).toContain(`${' '.repeat(45)}*\nERROR at line 1:\nORA-00988: missing or invalid password(s)`);
    expect(await sql(SYS, 'grant create session to n3 identified by x, y;')).toContain(`\n${' '.repeat(42)}*\nERROR at line 1:\nORA-00989: too many passwords for usernames given`);
    expect(await sql(SYS, 'grant create session to r1 identified by x;')).toContain("\n*\nERROR at line 1:\nORA-01920: user name 'R1' conflicts with another user or role name");
    expect(await sql(SYS, 'grant select on dual to n3 identified by x;')).toContain('ORA-00933: SQL command not properly ended');
    expect(await sql(SYS, 'grant create session to u8 foo;')).toContain('ORA-00933: SQL command not properly ended');
  });

  it('AUDIT BY and NOAUDIT BY an unknown user are ORA-01435 under the name', async () => {
    expect(await sql(SYS, 'audit table by nosuch;')).toContain('audit table by nosuch\n               *\nERROR at line 1:\nORA-01435: user does not exist');
    expect(await sql(SYS, 'noaudit table by nosuch;')).toContain('noaudit table by nosuch\n                 *\nERROR at line 1:\nORA-01435: user does not exist');
  });
});
