set lines 100 pages 100 tab off
create user zcu identified by "Zcu_12345" default tablespace users quota unlimited on users;
grant create session, create table, create type, create procedure to zcu;
create user zcv identified by "Zcv_12345";
grant create session to zcv;
connect zcu/Zcu_12345
create type n3 as table of nosuch;
/
show errors
create type n4 as object (id number, a nosuch, b sys.nosuch, c varchar2(5));
/
show errors
create type n5 as varray(3) of zcu.zz;
/
show errors
select name, type, line, position, text from user_errors order by 1, sequence;
select object_name, status from user_objects order by 1;
select type_name, typecode, attributes, incomplete from user_types order by 1;
create table t (x n3);
create type nosuch as object (k number);
/
alter type n3 compile;
select object_name, status from user_objects order by 1;
create table t (x n4);
create type w as object (a number, u nosuch);
/
create type nosuch as object (k number);
/
select object_name, status from user_objects where object_name = 'W';
create table tw (x w);
select object_name, status from user_objects where object_name = 'W';
create type y1 as object (a number, u nosuch3);
/
alter type y1 compile;
show errors
create table ty (x y1);
create type fw;
/
alter type fw compile;
create table tf (x fw);
create type q1 as object (a number,);
/
show errors
create type q2 as table of varchar2;
/
show errors
create type q3 as object (a number, a number);
/
show errors
create type q4 as object (a varchar2(50000));
/
show errors
create type q5 as object (a number(50));
/
show errors
create type q6 as object ();
/
show errors
create type q7 as object
 (a number,
  b zcu.nosuch,
  c nosuch2);
/
show errors
create type q8 as table of q7;
/
show errors
create type q9 as object (a q9);
/
show errors
create type qa as object;
/
select type_name, typecode, incomplete from user_types order by 1;
select object_name, object_type, status from user_objects order by 1;
create or replace type q1 as object (a number);
/
select object_name, object_type, status from user_objects where object_name = 'Q1';
select count(*) from user_errors where name = 'Q1';
connect / as sysdba
drop user zcu cascade;
drop user zcv cascade;
