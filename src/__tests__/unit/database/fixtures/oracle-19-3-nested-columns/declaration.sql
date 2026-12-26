set lines 170 pages 100 tab off
col v format a30
col n format a30
col phones format a40
col table_name format a14
col parent_table_name format a14
col parent_table_column format a14
col type_name format a10
col column_name format a16
col data_type format a12
col object_name format a16
create user zcu identified by "Zcu_12345" default tablespace users quota unlimited on users;
grant create session, create table, create type, create procedure, create view to zcu;
connect zcu/Zcu_12345
create type va as varray(3) of varchar2(5);
/
create type nt as table of number(3);
/
create type phone as object (kind varchar2(5), num varchar2(10));
/
create type phones as table of phone;
/
create table c0 (id number, n nt);
create table c0 (id number, v va) nested table v store as c0_v;
create table c0 (id number, v va) nested table zz store as c0_v;
create table c (id number, v va, n nt) nested table n store as c_n;
create table d (id number, p phones, n nt) nested table p store as d_p nested table n store as d_n return as locator;
create table e (id number, n nt) nested table n store as c_n;
select table_name, table_type_name, parent_table_name, parent_table_column, storage_spec, return_type, element_substitutable from user_nested_tables order by 1;
select parent_table_name, parent_table_column, type_name, storage_spec, return_type from user_varrays order by 1;
select table_name, nested from user_tables order by 1;
select regexp_replace(object_name, 'SYS_[CF].*', 'SYS_') object_name, object_type from user_objects order by 2, 1;
select table_name, column_name, data_type, data_length, column_id from user_tab_columns order by 1, 5;
desc c
desc d
insert into c values (1, va('a', 'b'), nt(1, 2, 3));
insert into c values (2, null, nt());
insert into c values (3, va(), null);
insert into c (id) values (4);
select * from c order by id;
select c.id, t.column_value from c, table(c.n) t order by 1, 2;
select c.id, t.column_value from c, table(c.n) (+) t order by 1, 2;
select c.id, t.column_value from c, table(c.v) t order by 1, 2;
select column_value from table(select n from c where id = 1) order by 1;
select column_value from the (select n from c where id = 1) order by 1;
insert into table(select n from c where id = 1) values (40);
insert into table(select n from c where id = 2) select level from dual connect by level <= 2;
insert into table(select n from c where id = 3) values (40);
insert into table(select n from c where id = 1) values (4000);
insert into table(select v from c where id = 1) values ('z');
update table(select n from c where id = 1) t set column_value = column_value * 2 where column_value = 2;
delete from table(select n from c where id = 1) t where t.column_value = 1;
delete from table(select n from c where id > 0);
select id, n, cardinality(n) k from c order by id;
insert into d values (1, phones(phone('home', '123'), phone('work', '456')), nt());
insert into d values (2, phones(phone('mobile', '123')), nt());
select id, p from d;
select d.id, t.kind, t.num from d, table(d.p) t where t.kind = 'work';
select d.id, t.* from d d, table(d.p) t;
update table(select p from d where id = 1) t set t.num = '789' where t.kind = 'home';
select d.id, t.* from d d, table(d.p) t order by 2;
select count(*) from c_n;
select count(*) from c where n is null;
select count(*) from c where n is empty;
select id from c where 40 member of n;
select id from c where v is not null order by id;
select id from c where n = nt(1, 2) order by id;
select id from c order by n;
select id from c where v = va('a', 'b');
create index c_ni on c_n (column_value);
create index c_vi on c (v);
create index c_nni on c (n);
drop table c_n;
truncate table c_n;
drop type va;
drop type nt;
drop type nt force;
drop table c;
select table_name from user_nested_tables order by 1;
select regexp_replace(object_name, 'BIN\$.*', 'BIN') object_name, original_name, type from user_recyclebin order by 3, 2;
connect / as sysdba
drop user zcu cascade;
