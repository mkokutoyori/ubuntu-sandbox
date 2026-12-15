set feedback on
alter session set container = FREEPDB1;
create table t78 (name varchar2(10), n number, "QN" number);
insert into t78 values ('a', 1, 2);
select u.name from t78 u;
select name, count(*) from t78 group by name;
select u.name || 'x', u.n + 1 from t78 u group by u.name, u.n;
select max(sum(u.n)) from t78 u group by u.name;
select u.name nm, min(u.n) from t78 u group by u.name;
select "QN", max(n) from t78 group by "QN";
drop table t78 purge;
exit
