set feedback on
alter session set container = FREEPDB1;
create user u75a identified by u75a quota unlimited on users;
create user u75b identified by u75b;
create user u75f identified by u75f;
grant create session, create table, create view to u75a;
grant create session to u75b, u75f;
create table u75a.t75 (a number);
insert into u75a.t75 values (1);
commit;
create view u75a.w75 as select a from u75a.t75;
create view u75a.v75 as select a from u75a.t75;
grant select on u75a.v75 to u75b;
grant insert on u75a.t75 to u75b;
grant insert, update, delete on u75a.v75 to u75f;
connect u75b/u75b@localhost:1521/FREEPDB1
select a from u75a.t75;
insert into u75a.w75 values (2);
update u75a.w75 set a = 3;
delete from u75a.w75;
select count(*) from u75a.w75 where a > 0;
select a from u75a.v75;
insert into u75a.v75 values (5);
explain plan for select a from u75a.w75;
explain plan for insert into u75a.w75 values (2);
explain plan for update u75a.t75 set a = 1;
connect u75f/u75f@localhost:1521/FREEPDB1
insert into u75a.v75 values (2);
update u75a.v75 set a = 3 where a = 2;
update u75a.v75 set a = 4;
delete from u75a.v75;
select a from u75a.v75;
explain plan for insert into u75a.v75 values (2);
explain plan for delete from u75a.v75;
rollback;
connect / as sysdba
alter session set container = FREEPDB1;
grant select on u75a.v75 to u75f;
connect u75f/u75f@localhost:1521/FREEPDB1
update u75a.v75 set a = 3 where a = 1;
select a from u75a.v75;
rollback;
connect / as sysdba
alter session set container = FREEPDB1;
drop user u75a cascade;
drop user u75b cascade;
drop user u75f cascade;
exit
