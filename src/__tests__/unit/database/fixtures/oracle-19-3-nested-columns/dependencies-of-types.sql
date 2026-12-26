create user zcu identified by "Zcu_12345" default tablespace users quota unlimited on users;
grant create session, create table, create type to zcu;
grant read, write on directory data_pump_dir to zcu;
connect zcu/Zcu_12345
create type nt as table of number(3);
/
create type phone as object (kind varchar2(5), num varchar2(10));
/
create type phones as table of phone;
/
create type ob as object (id number, tags nt);
/
create table c (id number primary key, n nt, p phones, x ob) nested table n store as c_n nested table p store as c_p nested table x.tags store as c_t;
create index c_ni on c_n (column_value);
insert into c values (1, nt(1, 2), phones(phone('a', '1')), ob(5, nt(6)));
insert into c values (2, nt(), null, null);
commit;
set lines 170 pages 100 tab off
create or replace type va as varray(3) of varchar2(5);
/
create table d (id number, n nt default nt( 7 ), v zcu.va default va('a','b')) nested table n store as d_n;
col data_default format a40
col column_name format a10
col name format a10
col referenced_name format a20
col referenced_owner format a10
col table_type format a10
select column_name, data_default from user_tab_columns where table_name = 'D' order by column_id;
select name, type, referenced_owner, referenced_name, referenced_type, dependency_type from user_dependencies order by 1, 2, 4;
select table_name, nested, table_type from user_object_tables;
select table_name, nested, table_type from user_all_tables order by 1;
drop type phone;
drop type phones;
drop type va;
drop type va validate;
drop type nt force;
select column_name, data_type, data_type_owner from user_tab_columns where table_name = 'D' order by column_id;
select id, n from d;
select id from d;
desc d
insert into d (id) values (1);
select dbms_metadata.get_ddl('TABLE', 'D') from dual;
create or replace type nt as table of number(3);
/
select id, n from d;
create or replace type phone as object (kind varchar2(9), num varchar2(10));
/
connect / as sysdba
drop user zcu cascade;
