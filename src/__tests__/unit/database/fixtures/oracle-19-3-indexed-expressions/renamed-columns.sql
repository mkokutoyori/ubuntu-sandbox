set lines 170 pages 100
column column_name format a12
create table system.zvf (a number, "a b" number, t varchar2(10), c number generated always as (case when a > 1 and a in (1,2) then nvl(a, 0) else -1 end), e varchar2(90) generated always as (upper(t) || 'x''y ' || to_char(a, '99') || "a b"), f as (a+1.50), g as (a * (a - 1)), constraint zf1 check (t is not null or a between 1 and 2), constraint zf2 check (lower(t) not like 'a%' escape '\'), constraint zf3 check (a in (1, 2,3) and not (a = 2)));
create index system.zfi on system.zvf (upper(t), a * 2, nvl(a, 1));
column search_condition format a60
column constraint_name format a8
column column_expression format a60
column data_default format a90
select column_name, data_default from dba_tab_columns where table_name = 'ZVF' and data_default is not null order by column_id;
select column_expression from dba_ind_expressions where table_name = 'ZVF' order by column_position;
alter table system.zvf rename column a to z;
alter table system.zvf rename column t to tt;
select column_name, data_default from dba_tab_columns where table_name = 'ZVF' and data_default is not null order by column_id;
select constraint_name, search_condition from dba_constraints where table_name = 'ZVF' order by 1;
select column_expression from dba_ind_expressions where table_name = 'ZVF' order by column_position;
create index system.zfj on system.zvf (case when z > 1 then 1 end);
create index system.zfk on system.zvf (decode(z, 1, null, z), tt||"a b");
select column_expression from dba_ind_expressions where table_name = 'ZVF' order by index_name, column_position;
select column_name, data_default from dba_tab_cols where table_name = 'ZVF' and hidden_column = 'YES' order by internal_column_id;
drop table system.zvf purge;
