/*
 * ENABLE_DDL_LOGGING, measured on Oracle 19.3 (docker exec ora19: <diag>/log/ddl_ORCL.log and <diag>/log/ddl/log.xml read after each script).
 * The parameter was accepted, displayed and without effect: neither file was ever written.
 *
 * - only statements that succeed are written (a unit created with compilation errors has succeeded), with their text as sent;
 * - written: tables, indexes, views, stored code, types, sequences, synonyms, tablespaces, profiles, clusters, DROP USER, TRUNCATE, RENAME, ALTER DATABASE
 *   except MOUNT, also from EXECUTE IMMEDIATE; not written: GRANT, REVOKE, COMMENT, CREATE / ALTER USER, roles, PURGE, materialized views, directories...;
 * - a stamp precedes an entry when the server process has written nothing for a second; the first message of log.xml alone carries version='2';
 * - ALTER SESSION SET enable_ddl_logging works and does not touch the value of the instance.
 *
 * Discriminated with `git stash push -- src/database src/adapters`, DdlLog.ts left in place: 8 of the 22 cases fall. The witness (nothing while the
 * parameter is FALSE) passes either way, and so do the 13 statements given to `loggedDdlText`, which describe the new file itself.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { loggedDdlText } from '@/database/oracle/alert/DdlLog';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';

const LOG = '/u01/app/oracle/diag/rdbms/orcl/ORCL/log';
const STAMP = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}[+-]\d\d:\d\d$/;

let lab: RmanLab;

const sql = (script: string): string => lab.sh(lab.prod, `sqlplus -s / as sysdba <<'Q'\nset define off sqlblanklines on\n${script}\nQ`);
const lines = (): string[] => lab.sh(lab.prod, `cat ${LOG}/ddl_ORCL.log`).split('\n').filter((line) => line !== '');
const entries = (): string[] => lines().filter((line) => !STAMP.test(line));
const IN_SESSION = 'alter session set enable_ddl_logging=true;';

beforeEach(async () => {
  resetAllOracleInstances();
  lab = await buildRmanLab();
});

describe('ENABLE_DDL_LOGGING', () => {
  it('writes nothing while it is FALSE (witness)', () => {
    expect(sql('create table zdl (id number);\ndrop table zdl;')).toContain('Table dropped.');
    expect(entries().join('\n')).not.toContain('diag_adl');
  });

  it('writes the statements that succeed, as typed, and none of the refused ones', () => {
    sql(`${IN_SESSION}
create table zdl (
  id number,

  n varchar2(10) default 'a&<b>"'
)  ;
create table zdl (id number);
create table zdl2 (id number primary key);
create table zdl3 (id number references zdl2);
drop table zdl2;
create unique index zdl_u on zdl(id);
alter table nulle_part add (x number);
drop user nulle_part;
truncate table zdl;
rename zdl to zdlr;
drop table zdl3;`);
    expect(entries()).toEqual([
      'diag_adl:create table zdl (', '  id number,', `  n varchar2(10) default 'a&<b>"'`, expect.stringMatching(/^\) *$/),
      'diag_adl:create table zdl2 (id number primary key)', 'diag_adl:create table zdl3 (id number references zdl2)',
      'diag_adl:create unique index zdl_u on zdl(id)', 'diag_adl:truncate table zdl', 'diag_adl:rename zdl to zdlr', 'diag_adl:drop table zdl3',
    ]);
  });

  it('keeps the final semicolon of stored code, writes a unit that does not compile and the DDL of EXECUTE IMMEDIATE', () => {
    sql(`${IN_SESSION}
create or replace procedure zdl_p is begin nulle_part; end;
/
begin execute immediate '/* c1 */ create sequence zdl_q'; execute immediate 'drop sequence zdl_q'; end;
/
drop procedure zdl_p;`);
    expect(entries()).toEqual([
      'diag_adl:create or replace procedure zdl_p is begin nulle_part; end;', 'diag_adl:/* c1 */ create sequence zdl_q', 'diag_adl:drop sequence zdl_q',
      'diag_adl:drop procedure zdl_p',
    ]);
  });

  it('does not write the statements that 19.3 leaves out', () => {
    sql(`${IN_SESSION}
create table zdl (id number);
grant select on zdl to system;
revoke select on zdl from system;
comment on table zdl is 'x';
create user zdl_u identified by "Azerty-2026";
alter user zdl_u account lock;
create role zdl_r;
drop role zdl_r;
create directory zdl_d as '/tmp';
drop directory zdl_d;
drop user zdl_u;`);
    expect(entries()).toEqual(['diag_adl:create table zdl (id number)', 'diag_adl:drop user zdl_u']);
  });

  it('stamps the first entry of the process and not the ones that follow at once', () => {
    sql(`${IN_SESSION}\ncreate table zdl (id number);\ndrop table zdl;`);
    const written = lines();
    expect(written).toHaveLength(3);
    expect(written[0]).toMatch(STAMP);
  });

  it('does not stamp an entry that follows the ALTER SYSTEM of the same process', () => {
    sql('alter system set enable_ddl_logging=true;\ncreate table zdl (id number);');
    expect(lines()).toEqual(['diag_adl:create table zdl (id number)']);
  });

  it('writes log.xml with the group and the message id, and the version on its first message only', () => {
    sql(`${IN_SESSION}\ncreate table zdl (n varchar2(3) default 'a&b');\ndrop table zdl;`);
    const xml = lab.sh(lab.prod, `cat ${LOG}/ddl/log.xml`);
    expect(xml.split('\n').slice(0, 7)).toEqual([
      expect.stringMatching(/^<msg time='[^']+' org_id='oracle' comp_id='rdbms'$/), " msg_id='opiexe:4850:2946163730' type='UNKNOWN' group='diag_adl'",
      expect.stringMatching(/^ level='16' host_id='[^']+' host_addr='[^']+'$/), expect.stringMatching(/^ pid='\d+' version='2'>$/),
      ' <txt>create table zdl (n varchar2(3) default &apos;a&amp;b&apos;)', ' </txt>', '</msg>',
    ]);
    expect(xml.match(/version='2'/g)).toHaveLength(1);
    expect(xml.match(/<msg /g)).toHaveLength(2);
  });

  it('follows ALTER SYSTEM for every session, and ALTER SESSION for one', () => {
    expect(sql(`${IN_SESSION}\nselect value from v$parameter where name='enable_ddl_logging';\nselect value from v$system_parameter where name='enable_ddl_logging';`)).toMatch(/TRUE[\s\S]*FALSE/);
    sql('create table zdl (id number);');
    expect(entries().join('\n')).not.toContain('diag_adl');
    sql('alter system set enable_ddl_logging=true;');
    sql('drop table zdl;');
    expect(entries()).toEqual(['diag_adl:drop table zdl']);
  });

  it('writes ALTER DATABASE OPEN and not ALTER DATABASE MOUNT', () => {
    sql(`shutdown immediate\nstartup nomount\n${IN_SESSION}\nalter database mount;\nalter database open;`);
    expect(entries()).toEqual(['diag_adl:alter database open']);
  });

  it.each([
    ['create /* c2 */ sequence s', true], ['create public synonym s for t', true], ['create bitmap index i on t(c)', true],
    ['create or replace noforce editionable view v as select 1 x from dual', true], ['create global temporary table t (c number)', true],
    ['create undo tablespace u datafile size 1m', true], ['alter database default tablespace users', true],
    ['alter database link l connect to a identified by b', false], ['create materialized view m as select 1 x from dual', false],
    ['create context c using p', false], ['purge table t', false], ['create library l as \'x\'', false], ['create schema authorization s create table t (c number)', false],
  ])('%s: %s', (statement, logged) => {
    expect(loggedDdlText(statement)).toBe(logged ? statement : null);
  });
});
