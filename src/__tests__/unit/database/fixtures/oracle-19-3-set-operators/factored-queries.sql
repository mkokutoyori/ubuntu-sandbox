set define off tab off lines 200
set pages 0
with t as (select 1 a from dual) select a from t union all select a+1 from t;
with t as (select 1 a from dual) select * from (select a from t);
with t as (select 1 a from dual) select 2 from dual where 1 in (select a from t);
with t as (select 1 a from dual) select (select max(a) from t) x from dual;
with t as (select 1 a from dual), u as (select a from (select a from t) union all select 5 from dual) select sum(a) from u;
with t as (select 1 a from dual) select x.a from (select a from t) x join (select a from t) y on x.a = y.a;
with t as (select 1 a from dual) select a from t where exists (select 1 from t z where z.a = t.a);
with t as (select 1 a from dual), t2 as (with t as (select 9 a from dual) select a from t) select t.a, t2.a from t, t2;
with r (n) as (select 1 from dual union all select n+1 from r where n < 3) select sum(n) from (select n from r) union all select max(n)*10 from r;
with t as (select 1 a from dual) select * from (with t as (select 2 a from dual) select a from t) union all select a from t;
with t as (select 1 a from dual) select a from T union all (select a+1 from "T") order by 1 desc;
with t as (select 1 a from dual), u as (select 1 from v), v as (select 1 from dual) select * from u;
create table zzt (a number);
with t as (select 1 a from dual), t2 as (select a*2 a from t) select * from zzt where a in (select a from t2);
insert into zzt with t as (select 1 a from dual) select a from (select * from t) union all select a+5 from t;
update zzt set a = (with t as (select 40 a from dual) select max(a) from (select a from t)) where a = 1;
delete from zzt where a in (with t as (select 40 a from dual) select a from t);
select * from zzt where a in ((select 6 from dual));
select * from zzt where a in ((select 6 from dual), 7);
select * from zzt where a = any ((select 6 from dual) union (select 7 from dual));
select ((select 3 from dual) + 1) x, ((select 3 from dual) minus (select 4 from dual)) y from dual;
create view zzv as with t as (select a from zzt) select x.a from (select a from t) x;
select * from zzv;
drop view zzv;
drop table zzt purge;
