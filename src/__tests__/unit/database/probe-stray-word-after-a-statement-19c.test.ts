/*
 * Measured on Oracle Database 19.3 EE (container ora19, sqlplus -s / as sysdba): one stray word typed after a complete
 * statement. The error depends on the statement that precedes the word: ALTER TABLE ORA-01735 (ORA-00933 after a DROP or
 * SET UNUSED column list, ORA-23290 under the first word for RENAME COLUMN, ORA-14047 after RENAME TO), CREATE and ALTER
 * USER or ROLE ORA-00922, CREATE INDEX ORA-02158, ALTER SYSTEM SET ORA-02065, TRUNCATE ORA-03291, and so on; ORA-00933
 * is only the default. The table holds the statement, the ORA number and the column of the caret, copied from the capture.
 * Before the fix 50 of the 111 cases fail (they answered ORA-00933 or executed); the others are the ORA-00933 rows and the
 * COMMIT and modify constraint rows, which are the witnesses that the lab and the table are sound.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';

const MEASURED: ReadonlyArray<readonly [string, string, number]> = [
  ['alter table agb_t zorglub', '01735', 18],
  ['alter table agb_t add c varchar2(3) zorglub', '01735', 36],
  ['alter table agb_t drop column d zorglub', '00933', 32],
  ['alter table agb_t modify d varchar2(3) zorglub', '01735', 39],
  ['alter table agb_t rename column d to e zorglub', '23290', 0],
  ['alter table agb_t rename to agb_u zorglub', '14047', 34],
  ['alter table agb_t read only zorglub', '01735', 28],
  ['alter table agb_t add (c number) zorglub', '01735', 33],
  ['alter table agb_t enable row movement zorglub', '01735', 38],
  ['alter table agb_t modify constraint agb_c not deferrable', '00933', 42],
  ['alter table agb_t drop constraint agb_c zorglub', '01735', 40],
  ['alter tablespace users online zorglub', '00933', 30],
  ['alter tablespace users autoextend on zorglub', '00900', 37],
  ['alter tablespace users nologging zorglub', '00933', 33],
  ['set transaction read only zorglub', '00933', 26],
  ['set transaction zorglub', '00900', 16],
  ['set role none zorglub', '00933', 14],
  ['savepoint a zorglub', '00933', 12],
  ['rollback zorglub', '02181', 9],
  ['rollback to a zorglub', '00933', 14],
  ['commit zorglub', '02185', 7],
  ['commit work zorglub', '02185', 12],
  ['select 1 a b from dual', '00923', 11],
  ['select 1 from dual zorglub zorglub', '00933', 27],
  ['select 1 from dual)', '00933', 18],
  ['select 1 from dual where 1=1 zorglub', '00933', 29],
  ['select 1 from dual order by 1 zorglub', '00933', 30],
  ['drop table agb_t zorglub', '00933', 17],
  ['drop view agb_v zorglub', '00933', 16],
  ['drop user agb_u zorglub', '00921', 16],
  ['drop role agb_r zorglub', '00921', 16],
  ['drop sequence agb_s zorglub', '00933', 20],
  ['drop index agb_i zorglub', '00933', 17],
  ['create sequence agb_s zorglub', '00933', 22],
  ['create role agb_r zorglub', '00922', 18],
  ['create synonym agb_y for agb_t zorglub', '00933', 31],
  ['create index agb_i on agb_t(d) zorglub', '02158', 31],
  ['create view agb_v as select 1 x from dual zorglub zorglub', '00933', 50],
  ['create table agb_w as select 1 x from dual zorglub zorglub', '00933', 51],
  ['create user agb_u identified by x zorglub', '00922', 34],
  ['alter user agb_u identified by x zorglub', '00922', 33],
  ['alter user system account unlock zorglub', '00922', 33],
  ['alter system checkpoint zorglub', '00933', 24],
  ['alter system switch logfile zorglub', '00933', 28],
  ['alter system set open_cursors=300 zorglub', '02065', 34],
  ['alter sequence agb_s zorglub', '02286', 21],
  ['alter view agb_v compile zorglub', '00922', 25],
  ['insert into agb_t values (1,\'a\') zorglub', '00933', 33],
  ['insert into agb_t values (1,\'a\'))', '00933', 32],
  ['delete from agb_t where 1=0 zorglub', '00933', 28],
  ['update agb_t set d=\'a\' where 1=0 zorglub', '00933', 33],
  ['truncate table agb_t zorglub', '03291', 21],
  ['comment on table agb_t is \'a\' zorglub', '00933', 30],
  ['lock table agb_t in share mode zorglub', '00933', 31],
  ['rename agb_t to agb_u zorglub', '00933', 22],
  ['purge recyclebin zorglub', '00933', 17],
  ['grant select on agb_t to system zorglub', '00933', 32],
  ['revoke select on agb_t from system zorglub', '00933', 35],
  ['audit select on agb_t zorglub', '00933', 22],
  ['explain plan for select 1 from dual zorglub zorglub', '00933', 44],
  ['alter index agb_i rename to agb_j zorglub', '14047', 34],
  ['rollback work zorglub', '02181', 14],
  ['drop user agb_u cascade zorglub', '00933', 24],
  ['drop tablespace agb_ts zorglub', '02173', 23],
  ['drop tablespace agb_ts including contents zorglub', '02173', 42],
  ['drop synonym agb_y zorglub', '00933', 19],
  ['drop directory agb_d zorglub', '00933', 21],
  ['drop profile agb_p zorglub', '00950', 19],
  ['drop trigger agb_g zorglub', '00933', 19],
  ['drop materialized view agb_m zorglub', '00933', 29],
  ['drop public synonym agb_y zorglub', '00933', 26],
  ['alter sequence agb_s increment by 2 zorglub', '00933', 36],
  ['create sequence agb_s2 increment by 2 zorglub', '00933', 38],
  ['create role agb_r not identified zorglub', '00922', 33],
  ['create role agb_r identified by x zorglub', '00922', 34],
  ['alter role dba not identified zorglub', '00922', 30],
  ['create directory agb_d as \'/tmp\' zorglub', '00901', 33],
  ['alter table agb_t set unused column d zorglub', '00933', 38],
  ['alter table agb_t set unused (d) zorglub', '00933', 33],
  ['alter table agb_t drop (d) zorglub', '00933', 27],
  ['alter table agb_t drop unused columns zorglub', '00933', 38],
  ['alter table agb_t drop primary key zorglub', '01735', 35],
  ['alter table agb_t rename constraint agb_c to agb_c2 zorglub', '23290', 0],
  ['alter table agb_t modify (d varchar2(3)) zorglub', '01735', 41],
  ['alter table agb_t add constraint agb_c3 check (id>0) zorglub', '01735', 53],
  ['alter table agb_t disable constraint agb_c zorglub', '00933', 43],
  ['alter table agb_t nologging zorglub', '01735', 28],
  ['alter trigger agb_g disable zorglub', '00933', 28],
  ['alter user system default role all zorglub', '00922', 35],
  ['alter user system quota 1m on users zorglub', '00922', 36],
  ['alter user system password expire zorglub', '00922', 34],
  ['grant dba to system with admin option zorglub', '00933', 38],
  ['grant select on agb_t to system with grant option zorglub', '00933', 50],
  ['revoke dba from system zorglub', '00933', 23],
  ['alter system set open_cursors=300 scope=memory zorglub', '02065', 47],
  ['alter system kill session \'1,2\' zorglub', '00933', 32],
  ['alter system flush shared_pool zorglub', '00933', 31],
  ['alter system reset open_cursors zorglub', '00933', 32],
  ['truncate table agb_t drop storage zorglub', '03291', 34],
  ['truncate table agb_t reuse storage zorglub', '03291', 35],
  ['create or replace view agb_v as select 1 x from dual with read only zorglub', '00933', 68],
  ['create unique index agb_i2 on agb_t(id,d) tablespace users zorglub', '02158', 59],
  ['create database link agb_l connect to a identified by b using \'x\' zorglub', '00933', 66],
  ['create materialized view agb_m as select 1 x from dual zorglub zorglub', '00933', 63],
  ['drop database link agb_l zorglub', '00933', 25],
  ['noaudit select on agb_t zorglub', '00933', 24],
  ['set constraints all immediate zorglub', '00933', 30],
  ['set constraint all deferred zorglub', '00933', 28],
  ['merge into agb_t a using dual on (1=0) when matched then update set d=\'a\' zorglub', '00933', 74],
  ['with x as (select 1 a from dual) select * from x zorglub zorglub', '00933', 57],
  ['create pfile=\'/tmp/agb.ora\' from spfile zorglub', '00933', 40],
];

const SETUP = [
  'create table agb_t (id number, d varchar2(10), constraint agb_c primary key (id));',
  'create view agb_v as select 1 x from dual;',
  'create sequence agb_s;',
  'create index agb_i on agb_t(d);',
  'alter session set "_ORACLE_SCRIPT"=true;',
];

describe('a stray word after a complete statement, against 19.3', () => {
  const answers = new Map<string, string>();

  beforeAll(async () => {
    __setSuperuserIsOsdba(true);
    const server = new LinuxServer('linux-server', 'ORA');
    const typed = MEASURED.flatMap(([statement]) => ['prompt @@@', `${statement};`]);
    const output = await server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${[...SETUP, ...typed].join('\n')}\nEOF`);
    output.split('@@@\n').slice(1).forEach((answer, index) => answers.set(MEASURED[index][0], answer));
  });

  it.each(MEASURED)('%s', (statement, code, caret) => {
    const lines = answers.get(statement)!.split('\n').filter(line => line.trim() !== '');
    expect(lines[0]).toBe(statement);
    expect(lines[1].indexOf('*')).toBe(caret);
    expect(lines[3]).toMatch(new RegExp(`^ORA-${code}: `));
  });
});
