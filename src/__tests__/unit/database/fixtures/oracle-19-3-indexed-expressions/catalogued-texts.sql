set lines 170 pages 100
create table system.zvg (id number, d date, n number(5,2), t varchar2(20), u varchar2(20), k char(3));
create index system.zg1 on system.zvg (trunc(d));
create index system.zg2 on system.zvg (to_char(d, 'YYYY-MM'), extract(year from d));
create index system.zg3 on system.zvg (n + n * 2 - 1, (n + 1) * 2, -n);
create index system.zg4 on system.zvg (substr(t, 1, 3) || '-' || u);
create index system.zg5 on system.zvg (nvl(t, 'none'), coalesce(t, u, 'x'));
create index system.zg6 on system.zvg (case t when 'a' then 1 when 'b' then 2 else 0 end);
create index system.zg7 on system.zvg (case when t is null then id end, case when t = 'O' and id > 3 then id else null end);
create index system.zg8 on system.zvg (case when t in ('a', 'b') or t like 'z%' then 1 end);
create index system.zg9 on system.zvg (n / 3, mod(id, 10), round(n, 1), abs(-n));
create index system.zga on system.zvg (cast(t as varchar2(5)), trim(t), trim(both 'x' from t));
create index system.zgb on system.zvg (d + 1, d - 7, add_months(d, -1));
create index system.zgc on system.zvg (upper(t) desc, id);
create index system.zgd on system.zvg (nvl2(t, 1, 0), greatest(id, n), lnnvl(id = 3));
create index system.zge on system.zvg (case when not (id = 1 or id = 2) then id end);
create index system.zgf on system.zvg (case when id between 1 and 5 then id end, case when id not in (1, 2) then 1 end, case when not id between 1 and 5 then 1 end);
create index system.zgg on system.zvg (t || id, id || '', 'c' || t);
create index system.zgh on system.zvg (decode(t, 'a', id, null), decode(t, 'a', 1, 'b', 2, 0));
create index system.zgi on system.zvg (0);
create index system.zgj on system.zvg (id, 1);
create index system.zgk on system.zvg (sysdate - d);
create index system.zgl on system.zvg (to_char(n), to_number(t), to_date(t, 'DD/MM/YYYY'));
create index system.zgm on system.zvg (to_number(t));
create index system.zgn on system.zvg (nope + 1);
create index system.zgo on system.zvg (regexp_substr(t, 'a+'), instr(t, 'a'), length(t));
column column_expression format a100
column index_name format a5
column column_position format 9
select index_name, column_position, column_expression from dba_ind_expressions where table_name = 'ZVG' order by 1, 2;
drop table system.zvg purge;
