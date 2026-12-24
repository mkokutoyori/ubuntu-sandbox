set tab off
set linesize 150
alter session set container = FREEPDB1;
create user u69 identified by u69;
grant create session, create table, unlimited tablespace to u69;
select count(*) from dba_roles where role = 'PLUSTRACE';
connect u69/u69@localhost:1521/FREEPDB1
set autotrace on maybe
show autotrace
set autotrace off
set autotrace on
show autotrace
set autotrace on explain
show autotrace
select 1 a from dual;
set autotrace on statistics
show autotrace
set autotrace traceonly
show autotrace
set autotrace traceonly explain
show autotrace
select 1 a from dual;
set autotrace off
connect / as sysdba
alter session set container = FREEPDB1;
grant select_catalog_role to u69;
connect u69/u69@localhost:1521/FREEPDB1
set autotrace on statistics
show autotrace
select 1 a from dual;
set autotrace off
connect / as sysdba
alter session set container = FREEPDB1;
drop user u69 cascade;
exit
