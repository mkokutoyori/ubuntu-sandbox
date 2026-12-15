set feedback on
connect system/oracle@localhost:1521/FREEPDB1
create table t80 (n number);
select * from t80, nosuch_t80;
select * from nosuch_t80 a, t80 b;
select * from t80 a , nosuch_t80 b, t80 c;
select n, m from t80;
select n from t80 x, t80 y;
select x.m from t80 x, t80 y;
select 1   
from dual   
where   ;
update t80 set n = ;
drop table t80 purge;
exit
