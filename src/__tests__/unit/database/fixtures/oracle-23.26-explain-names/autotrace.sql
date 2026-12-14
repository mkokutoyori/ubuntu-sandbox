set tab off
set linesize 150
alter session set container = FREEPDB1;
create user u70a identified by u70a quota unlimited on users;
create user u70b identified by u70b;
grant create session, create table, create view to u70a;
grant create session to u70b;
create table u70a.t70 (a number);
insert into u70a.t70 values (1);
commit;
create view u70a.v70 as select a from u70a.t70;
grant select on u70a.v70 to u70b;
connect u70b/u70b@localhost:1521/FREEPDB1
set autotrace on explain
select a from u70a.v70;
set autotrace traceonly explain
select a from u70a.v70;
set autotrace off
connect / as sysdba
alter session set container = FREEPDB1;
drop user u70a cascade;
drop user u70b cascade;
exit
