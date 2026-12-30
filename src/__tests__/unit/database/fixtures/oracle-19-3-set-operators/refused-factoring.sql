set define off tab off lines 200
set pages 0
create view zzv1 as with t as (with u as (select 1 a from dual) select a from u) select a from t;
select * from (with t as (with u as (select 1 a from dual) select a from u) select a from t);
with t as (select * from (with u as (select 1 a from dual) select a from u)) select a from t;
with t as (select 1 a from dual) select a from t union all (with u as (select 2 a from dual) select a from u);
with t as (select 1 a from dual) (with u as (select a from t) select a from u);
(with u as (select 2 a from dual) select a from u) union all select 1 from dual;
select 1 from dual union all with u as (select 2 a from dual) select a from u;
with u as (select v.a from v), v as (select 1 a from dual) select * from u;
with u as (select a from u) select * from u;
with u as (select 1 a from dual), u as (select 2 a from dual) select * from u;
with u as (select 1 a from dual) select 1 from dual;
select 1 from dual union select 1/0 from dual;
select level from dual connect by level < 3 union all (select 1/0 from dual union select 2 from dual);
select 1 a from dual order by 1 minus select 2 from dual;
select 1 a from dual fetch first 1 rows only union all select 2 from dual;
prompt === tables
create table zv (a number);
insert into zv values (7);
with u as (select a from zv), zv as (select 1 a from dual) select * from u;
with zv as (select a from zv) select * from zv;
with zv as (select a from (select a from zv)) select * from zv;
with zv as (select 1 a from dual where 1 in (select a from zv)) select * from zv;
with zv as (select a from zv union all select 1 from dual) select * from zv;
with zv as (select 1 a from dual union all select a+1 from zv where a < 3) select * from zv;
with zv (a) as (select 1 a from dual union all select a+1 from zv where a < 3) select * from zv;
with zv (a) as (select a from zv) select * from zv;
with zv (a) as (select 1 from dual union select a+1 from zv where a < 3) select * from zv;
with zv (a) as (select a+1 from zv where a < 3 union all select 1 from dual) select * from zv;
with t as (select 1 a, 2 b from dual), u (x) as (select a, b from t) select * from u;
drop table zv purge;
