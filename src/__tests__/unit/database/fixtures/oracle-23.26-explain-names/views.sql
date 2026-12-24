set feedback on
alter session set container = FREEPDB1;
create user u75a identified by u75a quota unlimited on users;
create user u75c identified by u75c;
create user u75d identified by u75d;
create user u75e identified by u75e;
grant create session, create table, create view to u75a;
grant create session to u75c, u75d, u75e;
create table u75a.t75 (a number);
insert into u75a.t75 values (1);
commit;
create view u75a.v75 as select a from u75a.t75;
create view u75a.v2 as select a from u75a.v75;
grant select on u75a.v75 to u75d;
grant select on u75a.t75 to u75d;
grant select on u75a.v2 to u75e;
grant insert on u75a.t75 to u75e;
grant select on u75a.v75 to u75e;
connect u75c/u75c@localhost:1521/FREEPDB1
explain plan for select a from u75a.v75;
select a from u75a.v75;
connect u75d/u75d@localhost:1521/FREEPDB1
explain plan for select a from u75a.v75;
explain plan for insert into u75a.v75 values (1);
explain plan for select a from u75a.v2;
connect u75e/u75e@localhost:1521/FREEPDB1
explain plan for select a from u75a.v2;
explain plan for select a from u75a.v75;
explain plan for select a from u75a.v75 where a in (select a from u75a.v2);
select a from u75a.v2;
explain plan for select a from (select a from u75a.v75);
explain plan for with q as (select a from u75a.v75) select a from q;
explain plan for select a from u75a.t75;
connect / as sysdba
alter session set container = FREEPDB1;
drop user u75a cascade;
drop user u75c cascade;
drop user u75d cascade;
drop user u75e cascade;
exit
