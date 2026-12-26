set lines 170 pages 100 tab off long 5000
create user zcu identified by "Zcu_12345" default tablespace users quota unlimited on users;
grant create session, create table, create type to zcu;
connect zcu/Zcu_12345
create type nt as table of number(3);
/
create type va as varray(3) of varchar2(5);
/
create type ob as object (id number, tags nt);
/
create type big as varray(1000) of varchar2(100);
/
create table c (id number, n nt default nt(7), v va, x ob) nested table n store as c_n nested table x.tags store as c_t return as locator;
create table d (id number, n nt) nested table n store as d_n ((primary key (nested_table_id, column_value)) organization index compress);
create table e (id number, b big);
create table f (id number, n nt) nested table n store as f_n;
create unique index f_u on f_n (nested_table_id, column_value);
exec dbms_metadata.set_transform_param(dbms_metadata.session_transform, 'SQLTERMINATOR', true)
select dbms_metadata.get_ddl('TABLE', 'C') from dual;
select dbms_metadata.get_ddl('TABLE', 'D') from dual;
select dbms_metadata.get_ddl('TABLE', 'E') from dual;
exec dbms_metadata.set_transform_param(dbms_metadata.session_transform, 'STORAGE', false)
exec dbms_metadata.set_transform_param(dbms_metadata.session_transform, 'SEGMENT_ATTRIBUTES', false)
select dbms_metadata.get_ddl('TABLE', 'C') from dual;
select dbms_metadata.get_ddl('TABLE', 'D') from dual;
select dbms_metadata.get_ddl('INDEX', 'F_U') from dual;
connect / as sysdba
drop user zcu cascade;
