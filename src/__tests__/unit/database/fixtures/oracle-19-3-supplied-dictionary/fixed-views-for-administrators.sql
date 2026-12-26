set lines 170 pages 100 tab off
col owner format a10
col table_name format a24
col table_owner format a11
col synonym_name format a22
col object_name format a22
col object_type format a12
col view_name format a22
col column_name format a22
col data_type format a24
col collation format a15
col character_set_name format a8
col privilege format a10
col qualified_col_name format a22
col text_vc format a165
col sharing format a14
col evaluation_edition format a5
col db_link format a5
create user zcu identified by "Zcu_12345";
create user zcv identified by "Zcv_12345";
grant create session, dba to zcv;
grant create session, drop any table, alter any table, drop any view, comment any table, grant any object privilege to zcu;
connect zcv/Zcv_12345
grant select on v$instance to zcu;
grant select on sys.v$instance to zcu;
revoke select on v$instance from zcu;
audit select on v$instance;
drop view v$instance;
drop view sys.v$instance;
drop table v$instance;
drop table sys.v$instance;
alter table v$instance add (a number);
alter table sys.v$instance add (a number);
truncate table v$instance;
truncate table sys.v$instance;
lock table v$instance in share mode;
lock table sys.v$instance in share mode;
comment on table v$instance is 'x';
comment on table sys.v$instance is 'x';
create index zi on v$instance(instance_name);
create index zi on sys.v$instance(instance_name);
analyze table sys.v$instance compute statistics;
select count(*) from sys.v$instance;
select count(*) from v_$instance;
select count(*) from sys.v_$instance;
connect zcu/Zcu_12345
grant select on v$instance to zcv;
grant select on sys.v$instance to zcv;
comment on table v$instance is 'x';
drop view sys.v$instance;
lock table v$instance in share mode;
connect / as sysdba
drop user zcu cascade;
drop user zcv cascade;
comment on column v$instance.status is 'x';
comment on column v_$instance.status is 'x';
insert into v$instance values (1);
create or replace view v$instance as select 1 a from dual;
create table v$instance (a number);
create synonym v$instance for dual;
create table v$zork (a number);
drop table v$zork purge;
