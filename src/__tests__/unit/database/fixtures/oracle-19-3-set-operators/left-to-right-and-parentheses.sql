set pages 0 define off tab off
prompt a
select 1 n from dual minus select 2 from dual minus select 1 from dual;
prompt b
select 1 n from dual minus (select 2 from dual) union select 3 from dual;
prompt c
select 1 n from dual minus (select 1 from dual) union all (select 3 from dual) union all select 4 from dual;
prompt d
select 1 n from dual union all select 1 from dual union select 2 from dual union all select 2 from dual;
prompt e
select 1 n from dual union select 2 from dual minus select 1 from dual intersect select 2 from dual;
prompt f
select 1 n from dual union all (select 1 from dual union select 1 from dual) union all select 1 from dual;
prompt g
(select 1 n from dual union all select 1 from dual) union all select 5 from dual;
prompt h
(select 1 n from dual union select 2 from dual) minus (select 1 from dual union select 7 from dual) union all select 9 from dual;
prompt i
((select 1 n from dual union select 2 from dual) minus select 2 from dual) union all (select 9 from dual minus (select 9 from dual minus select 9 from dual));
prompt j
select 3 n from dual union (select 5 from dual union all select 4 from dual) order by 1 desc;
prompt k
select 3 n from dual union (select 5 from dual) order by n desc fetch first 1 rows only;
prompt l
select * from (select 1 n from dual minus select 2 from dual minus select 1 from dual);
prompt m
with t as (select 1 n from dual minus select 2 from dual minus select 1 from dual) select count(*) from t;
prompt n
select count(*) from dual where 1 in (select 1 from dual minus select 2 from dual minus select 1 from dual);
prompt o
select 1 n from dual union all (select 2 from dual order by 1);
prompt p
(select 2 n from dual order by 1) union all select 1 from dual;
prompt q
(select 2 n from dual union all select 1 from dual) order by 1;
prompt r
(select 2 n from dual);
prompt s
((select 2 n from dual)) order by 1;
prompt t
select 1 n from dual minus select 1, 2 from dual minus select 3 from dual;
prompt u
select 1 n from dual minus select 'a' from dual minus select 3 from dual;
prompt v
select 1 n from dual union all select 2 from dual minus select 'a' from dual;
prompt w
(select 2 n from dual fetch first 1 rows only) union all select 1 from dual;
