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
grant select on v$instance to zcu;
grant select on sys.v$instance to zcu;
grant select on gv$instance to zcu;
grant select on x$ksppi to zcu;
grant update on v$instance to zcu;
grant select on v$nothing to zcu;
grant select on v$instance to nobody;
grant select, insert on v_$instance to zcu;
revoke select on v$instance from zcu;
revoke select on v$instance from nobody;
audit select on v$instance;
create view system.zv as select * from v$instance;
create synonym system.zs for v$instance;
select count(*) from system.zs;
drop synonym system.zs;
create index system.zi on v$instance(instance_name);
comment on table v$instance is 'x';
drop view system.zv;
drop view v$instance;
drop view v_$nothing;
drop table v$instance;
alter table v$instance add (a number);
truncate table v$instance;
lock table v$instance in share mode;
drop user zcu;
select count(*) from v_$instance;
select count(*) from sys.v_$instance;
select count(*) from sys.v$instance;
select count(*) from gv_$instance;
