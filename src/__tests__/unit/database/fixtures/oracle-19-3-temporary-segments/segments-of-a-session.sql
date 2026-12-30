set define off tab off lines 200 pages 50 feedback off
create user ztu identified by "Ztu_1234x" quota unlimited on users;
grant create session, create table, select_catalog_role to ztu;
connect ztu/Ztu_1234x
set feedback off
col username for a8
col "USER" for a8
col tablespace for a8
col sql_id for a13
create global temporary table g1 (a number, b varchar2(100)) on commit preserve rows;
create index g1i on g1 (a);
create global temporary table g2 (a number, b varchar2(100)) on commit delete rows;
create global temporary table g3 (a number primary key, c clob) on commit preserve rows;
prompt == nothing written
select username, "USER", tablespace, contents, segtype, extents, blocks from v$sort_usage where username = 'ZTU';
select count(*) from g1;
select username, "USER", tablespace, contents, segtype, extents, blocks from v$sort_usage where username = 'ZTU';
prompt == one row in each
insert into g1 values (1, 'x');
insert into g2 values (1, 'x');
select segtype, extents, blocks, segfile#, segrfno#, ts#, con_id, decode(session_num, (select serial# from v$session where sid = sys_context('userenv','sid')), 'serial', 'other') n from v$sort_usage where username = 'ZTU' order by segtype;
prompt == many rows
insert into g1 select level, rpad('x', 100, 'x') from dual connect by level <= 20000;
select segtype, extents, blocks from v$tempseg_usage where username = 'ZTU' order by segtype, blocks;
prompt == g3
insert into g3 values (1, 'small');
select segtype, extents, blocks from v$tempseg_usage where username = 'ZTU' order by segtype, blocks;
prompt == rollback
rollback;
select segtype, extents, blocks from v$tempseg_usage where username = 'ZTU' order by segtype, blocks;
prompt == again then commit
insert into g2 values (1, 'x');
insert into g1 values (1, 'x');
commit;
select segtype, extents, blocks from v$tempseg_usage where username = 'ZTU' order by segtype, blocks;
prompt == delete
delete from g1;
commit;
select segtype, extents, blocks from v$tempseg_usage where username = 'ZTU' order by segtype, blocks;
prompt == truncate
truncate table g1;
select segtype, extents, blocks from v$tempseg_usage where username = 'ZTU' order by segtype, blocks;
prompt == truncate g3
truncate table g3;
select segtype, extents, blocks from v$tempseg_usage where username = 'ZTU' order by segtype, blocks;
prompt == a new session sees none
connect ztu/Ztu_1234x
select segtype, extents, blocks from v$tempseg_usage where username = 'ZTU' order by segtype, blocks;
connect / as sysdba
drop user ztu cascade;
