set lines 150 pages 200 tab off
column table_name format a22
column duration format a12
column owner format a8
column object_name format a22
show parameter private_temp
create user zcu identified by "Zcu_12345" quota unlimited on users;
grant create session, create table, create procedure, create view, create synonym, create trigger, select any dictionary to zcu;
create private temporary table ora$ptt_s (a number);
connect zcu/Zcu_12345
create private temporary table t (a number);
create private temporary table ora$ptt_a (a number, b varchar2(10));
insert into ora$ptt_a values (1, 'x');
select * from ora$ptt_a;
select table_name from user_tables;
select owner, table_name, duration, num_rows from dba_private_temp_tables;
select table_name, duration, tablespace_name from user_private_temp_tables;
select object_name from user_objects;
desc ora$ptt_a
commit;
select * from ora$ptt_a;
create private temporary table ora$ptt_b (a number) on commit preserve definition;
insert into ora$ptt_b values (2);
select table_name, duration from user_private_temp_tables;
commit;
select * from ora$ptt_b;
rollback;
select * from ora$ptt_b;
create private temporary table ora$ptt_b (a number) on commit preserve definition;
create private temporary table ora$ptt_c on commit drop definition as select level n from dual connect by level < 4;
select count(*) from ora$ptt_c;
create table zz (a number);
select count(*) from ora$ptt_c;
select count(*) from ora$ptt_b;
create private temporary table ora$ptt_d (a number primary key);
create private temporary table ora$ptt_d (a number default 5);
create private temporary table ora$ptt_d (a number not null);
create private temporary table ora$ptt_d (a number check (a > 0));
create private temporary table ora$ptt_d (a number) on commit delete rows;
create private temporary table ora$ptt_d (a number) on commit preserve rows;
create private temporary table ora$ptt_d (a number) tablespace users;
create private temporary table ora$ptt_d (a number) tablespace temp;
create private temporary table ora$ptt_e (a number) on commit preserve definition;
create index i1 on ora$ptt_e (a);
create view v1 as select * from ora$ptt_e;
create synonym s1 for ora$ptt_e;
create or replace procedure p1 is n number; begin select count(*) into n from ora$ptt_e; end;
/
show errors
alter table ora$ptt_e add (b number);
alter table ora$ptt_e rename to ora$ptt_f;
rename ora$ptt_e to ora$ptt_f;
truncate table ora$ptt_e;
grant select on ora$ptt_e to system;
comment on table ora$ptt_e is 'x';
drop table ora$ptt_e;
select table_name, duration from user_private_temp_tables;
create table ora$ptt_z (a number);
create global temporary table ora$ptt_z (a number);
create view ora$ptt_v as select 1 a from dual;
create table t2 as select * from ora$ptt_b;
create private temporary table zcu.ora$ptt_g (a number);
drop table ora$ptt_nope;
connect zcu/Zcu_12345
select table_name, duration from user_private_temp_tables;
select * from ora$ptt_b;
connect / as sysdba
drop user zcu cascade;
