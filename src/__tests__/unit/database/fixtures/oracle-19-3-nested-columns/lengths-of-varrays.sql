set lines 170 pages 100 tab off
create user zcu identified by "Zcu_12345" default tablespace users quota unlimited on users;
grant create session, create table, create type to zcu;
connect zcu/Zcu_12345
create type v1 as varray(1) of varchar2(5);
/
create type v2 as varray(10) of varchar2(5);
/
create type v3 as varray(3) of varchar2(10);
/
create type v4 as varray(3) of number;
/
create type v5 as varray(3) of number(3);
/
create type v6 as varray(3) of date;
/
create type v7 as varray(1000) of varchar2(100);
/
create type v8 as varray(100) of varchar2(300);
/
create type v9 as varray(30) of varchar2(10);
/
create type va as varray(3) of raw(10);
/
create type vb as varray(3) of timestamp;
/
create type vc as varray(3) of char(4);
/
create type vd as varray(300) of number;
/
create type ob as object (a number, b varchar2(10));
/
create type ob1 as object (b varchar2(10));
/
create type ob2 as object (a date, b varchar2(10), c varchar2(20));
/
create type ve as varray(3) of ob;
/
create type vf as varray(3) of ob1;
/
create type vg as varray(3) of ob2;
/
create type vh as varray(100) of varchar2(40);
/
create type vi as varray(100) of varchar2(30);
/
create type vj as varray(250) of varchar2(5);
/
create type vk as varray(260) of varchar2(5);
/
create table t (c1 v1, c2 v2, c3 v3, c4 v4, c5 v5, c6 v6, c7 v7, c8 v8, c9 v9, ca va, cb vb, cc vc, cd vd, ce ve, cf vf, cg vg, ch vh, ci vi, cj vj, ck vk, o ob, o1 ob1, o2 ob2);
col column_name format a12
col data_type format a10
select column_name, data_type, data_length from user_tab_columns order by column_id;
select column_name, segment_name from user_lobs;
connect / as sysdba
drop user zcu cascade;
