set lines 170 pages 100
create table system.zvc (a number, b number, c number generated always as (a * 2), d number);
alter table system.zvc drop (b, a);
select column_name from dba_tab_columns where table_name = 'ZVC' order by column_id;
alter table system.zvc rename column a to z;
select data_default from dba_tab_columns where table_name = 'ZVC' and column_name = 'C';
alter table system.zvc drop (z, c);
alter table system.zvc drop (c, z);
alter table system.zvc drop column c;
alter table system.zvc drop column z;
select column_name from dba_tab_columns where table_name = 'ZVC' order by column_id;
drop table system.zvc purge;
