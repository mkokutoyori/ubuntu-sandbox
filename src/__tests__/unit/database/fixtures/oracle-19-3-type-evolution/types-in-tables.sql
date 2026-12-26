set lines 100 pages 100 tab off
create user zcu identified by "Zcu_12345" default tablespace users quota unlimited on users;
grant create session, create table, create type, create procedure to zcu;
create user zcv identified by "Zcv_12345";
grant create session to zcv;
connect zcu/Zcu_12345
create type i as object (a number, b number);
/
create type o as object (n number, i1 i);
/
create type os as table of o;
/
create table t (k number primary key, x o, z os) nested table z store as t_z;
create table t2 (y i, w varchar2(5));
insert into t values (1, o(1, i(2, 3)), os(o(4, i(5, 6)), o(7, null)));
insert into t2 values (i(8, 9), 'w');
commit;
select column_name, data_type, internal_column_id i from user_tab_cols where table_name = 'T' order by 3;
alter type i
  add attribute (c varchar2(3))
  cascade;
connect zcu/Zcu_12345
select x, z from t;
select y, t.y.c from t2 t;
update t2 t set t.y.c = 'abc';
update t2 t set t.y.c = 'abcd';
select column_name, data_type, internal_column_id i from user_tab_cols where table_name = 'T' order by 3;
select column_name, data_type, internal_column_id i from user_tab_cols where table_name = 'T2' order by 3;
select column_name, data_type, internal_column_id i, column_id from user_tab_cols where table_name = 'T3' order by 3;
create index t2i on t2 (y.b);
create index t2j on t2 (y.a, y.b);
alter type i drop attribute b cascade;
select index_name from user_indexes where table_name = 'T2';
select column_name, data_type, internal_column_id i from user_tab_cols where table_name = 'T2' order by 3;
connect zcu/Zcu_12345
select x, z from t;
select y from t2 t;
alter type i modify attribute c varchar2(9), add attribute d date cascade;
alter type o add attribute i2 i cascade;
connect zcu/Zcu_12345
select x, z from t;
select dbms_metadata.get_ddl('TYPE', 'I') from dual;
select dbms_metadata.get_ddl('TYPE', 'O') from dual;
select line, text from user_source where name = 'I' order by line;
drop type o;
create or replace type i as object (a number);
/
alter type i final;
alter type i final cascade;
alter type i not final cascade;
alter type i not instantiable cascade;
alter type i drop attribute a, drop attribute c, drop attribute d cascade;
alter type os add attribute x number;
alter type os modify limit 5;
alter type os modify element type number;
connect / as sysdba
drop user zcu cascade;
drop user zcv cascade;
