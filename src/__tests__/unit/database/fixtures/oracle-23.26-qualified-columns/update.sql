set feedback on
alter session set container = FREEPDB1;
create table t78 (name varchar2(10), n number, "QN" number);
insert into t78 values ('a', 1, 2);
update t78 u set u.n = 3 where u.n = 1;
update t78 set t78.n = 4;
update t78 u set (u.n, u.name) = (select 5, 'b' from dual);
update t78 set sys.t78.n = 6;
update t78 u set u."QN" = 7;
update t78 u set t78.n = 8;
update t78 u set x.n = 9;
update t78 set system.t78.n = 10;
update t78 u set sys.u.n = 11;
update t78 u set u.nosuch = 12;
update t78 u set (u.n, x.name) = (select 13, 'c' from dual);
update t78 u set u.n = 14, t78.name = 'd';
select * from t78;
drop table t78 purge;
exit
