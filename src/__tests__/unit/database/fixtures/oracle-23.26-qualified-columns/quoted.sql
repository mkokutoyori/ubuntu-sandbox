set feedback on
alter session set container = FREEPDB1;
create table t78 (name varchar2(10), n number, "QN" number);
insert into t78 values ('a', 1, 2);
select u."QN" from t78 u;
select u."QN", max(u.n) from t78 u group by u."QN";
select t78."QN" from t78 where t78."QN" = 2 order by t78."QN";
select sys.t78."QN" from sys.t78;
select u."NAME" from t78 u where u."N" = 1;
update t78 u set u."QN" = 3 where u."QN" = 2;
select u."QN" from t78 u;
drop table t78 purge;
exit
