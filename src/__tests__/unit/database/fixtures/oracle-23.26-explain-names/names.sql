set feedback on
alter session set container = FREEPDB1;
create user u75a identified by u75a quota unlimited on users;
grant create session, create table to u75a;
create table u75a.t75 (a number);
connect u75a/u75a@localhost:1521/FREEPDB1
explain plan for select * from nosuch;
explain plan for select nosuchcol from t75;
explain plan for select a from t75 where a in (select b from nosuch2);
explain plan for with q as (select a from t75) select a from q;
explain plan for select a from t75, nosuch3;
explain plan for insert into nosuch values (1);
explain plan for insert into t75 (nosuchcol) values (1);
explain plan for insert into t75 select a from nosuch4;
explain plan for update t75 set nosuchcol = 1;
explain plan for update t75 set a = 1 where nosuchcol = 2;
explain plan for delete from nosuch;
explain plan for delete from t75 where nosuchcol = 1;
connect / as sysdba
alter session set container = FREEPDB1;
drop user u75a cascade;
exit
