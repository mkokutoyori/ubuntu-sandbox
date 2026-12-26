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
create table system.zt (a number default 1, b varchar2(5), c date);
select column_name, data_upgraded, hidden_column from dba_tab_cols where owner='SYSTEM' and table_name = 'ZT';
create user zcu identified by "Zcu_12345";
grant create session, create view, create synonym, create table to zcu;
grant unlimited tablespace to zcu;
create view zcu.v1 as select * from system.zt;
create view zcu.v2 as select * from dba_users;
create view zcu.v3 as select * from v$version;
create view zcu.v4 as select * from user_tables;
create or replace force view zcu.v5 as select * from system.zt;
grant select on v_$instance to zcu;
create view zcu.v6 as select instance_name from v$instance;
select * from zcu.v6 where 1 = 0;
grant select on system.zt to zcu;
create view zcu.v1 as select * from system.zt;
grant select_catalog_role to zcu;
create view zcu.v2 as select * from dba_users;
connect zcu/Zcu_12345
create view v2 as select * from dba_users;
create view v7 as select * from system.zt;
select count(*) from v$instance;
grant select on v$instance to system;
drop view v$instance;
drop table v$instance;
alter table v$instance add (a number);
alter table v$nothing add (a number);
truncate table v$instance;
lock table v$instance in share mode;
comment on table v$instance is 'x';
create index zi on v$instance(instance_name);
create synonym zs for v$instance;
select count(*) from zs;
create table v$instance (a number);
insert into v$instance values (1);
select count(*) from v$instance;
drop table v$instance;
analyze table v$instance compute statistics;
rename v$instance to zz;
drop synonym v$instance;
create trigger zr before insert on v$instance begin null; end;
/
connect / as sysdba
drop user zcu cascade;
drop table system.zt purge;
analyze table v$instance compute statistics;
create trigger system.zr before insert on v$instance begin null; end;
/
drop trigger system.zr;
noaudit select on v$instance;
