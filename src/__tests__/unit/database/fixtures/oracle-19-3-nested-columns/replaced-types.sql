create user zcu identified by "Zcu_12345" default tablespace users quota unlimited on users;
grant create session, create table, create type, create procedure to zcu;
connect zcu/Zcu_12345
set lines 170 pages 100 tab off
create type phone as object (kind varchar2(5), num varchar2(10));
/
create type phones as table of phone;
/
create or replace type phone as object (kind varchar2(5), num varchar2(10));
/
create or replace type phone as object (kind varchar2(6), num varchar2(10));
/
drop type phone;
create or replace type phone force as object (kind varchar2(6), num varchar2(10));
/
create table c (id number, p phones) nested table p store as c_p;
create or replace type phone force as object (kind varchar2(7), num varchar2(10));
/
create or replace type phone as object (kind varchar2(6), num varchar2(10));
/
create or replace type phones as table of phone;
/
create or replace procedure q as x phones; begin null; end;
/
col object_name format a12
drop table c purge;
drop type phones;
drop type phone;
select object_name, object_type, status from user_objects order by 1;
drop type nosuch;
create type a1 as object (id number);
/
create type a2 as object (a a1);
/
drop type a1 force;
select object_name, object_type, status from user_objects order by 1;
create table e (x a2);
select type_name, attributes, incomplete from user_types order by 1;
connect / as sysdba
drop user zcu cascade;
