set feedback on
alter session set container = FREEPDB1;
create table t78 (name varchar2(10), n number, "QN" number);
insert into t78 values ('a', 1, 2);
select u.name, count(*) from t78 u group by u.name;
select u.name, count(u.n) from t78 u group by u.name;
select u.name, h.n from t78 u join t78 h on h.n = u.n group by u.name, h.n;
select t78.name, sum(t78.n) total from t78 group by t78.name;
select count(*), u.n from t78 u group by u.n having u.n > 0;
select u.name from t78 u group by rollup(u.name);
select u.name, u.n from t78 u group by cube(u.name, u.n) having grouping(u.name) = 0 and grouping(u.n) = 0;
drop table t78 purge;
exit
