set lines 100 pages 100 tab off
create user zcu identified by "Zcu_12345" default tablespace users quota unlimited on users;
grant create session, create table, create type, create procedure to zcu;
create user zcv identified by "Zcv_12345";
grant create session to zcv;
connect zcu/Zcu_12345
create type s as object (a number, b number(5), c varchar2(5));
/
alter type s add attribute d number;
alter type s modify attribute b number(7);
alter type s modify attribute b number(6);
alter type s modify attribute b number(9,2);
alter type s modify attribute b number;
alter type s modify attribute c varchar2(9);
alter type s modify attribute c number;
alter type s modify attribute c char(20);
alter type s compile;
select object_name, subobject_name, status, object_type from user_objects order by 1, 2;
column text format a60
select typecode, status, line, text, version#, length(hashcode) from user_type_versions where type_name = 'S' order by version#, line;
create type n as table of number;
/
create type v as object (a number, m number);
/
create table tv (k number, x v, check (x.a > 0));
insert into tv values (1, v(1, 2));
alter type v drop attribute m cascade;
select constraint_name, constraint_type from user_constraints where table_name = 'TV' and constraint_name not like 'SYS%';
alter type v add attribute z number cascade;
alter type v drop attribute a cascade;
alter type v add attribute g n cascade;
select table_type_name, parent_table_column from user_nested_tables where parent_table_name = 'TV';
alter table tv add q number;
select column_name, data_type, internal_column_id i from user_tab_cols where table_name = 'TV' order by 3;
alter type n add attribute z number cascade;
drop type s;
create type s as object (a number);
/
select count(*) from user_objects where object_name = 'S';
alter type s not final;
alter type s not instantiable;
alter type s instantiable, final;
select final, instantiable from user_types where type_name = 'S';
connect / as sysdba
drop user zcu cascade;
drop user zcv cascade;
