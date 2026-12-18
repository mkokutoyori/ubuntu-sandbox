set feedback on
alter session set container = FREEPDB1;
create user u75a identified by u75a quota unlimited on users;
create user u75b identified by u75b;
grant create session, create table, create view to u75a;
grant create session to u75b;
create table u75a.t75 (a number, j varchar2(100));
insert into u75a.t75 values (1, '{"x":[1,2]}');
commit;
create view u75a.v75 as select a from u75a.t75;
grant select on u75a.v75 to u75b;
grant select on u75a.t75 to u75b;
connect u75a/u75a@localhost:1521/FREEPDB1
explain plan for select a from t75;
explain plan for select jt.x from t75, json_table(t75.j, '$.x[*]' columns (x number path '$')) jt;
explain plan for update t75 set a = 2;
connect u75b/u75b@localhost:1521/FREEPDB1
select a from u75a.v75;
explain plan for select a from u75a.v75;
connect / as sysdba
alter session set container = FREEPDB1;
drop user u75a cascade;
drop user u75b cascade;
exit
