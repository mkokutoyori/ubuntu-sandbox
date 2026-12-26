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
select username, con_id from cdb_users where username in ('SYS', 'SYSTEM') order by 1;
select tablespace_name, con_id from cdb_tablespaces where tablespace_name = 'SYSTEM';
select column_name from dba_tab_columns where table_name = 'CDB_CLUSTERS' and column_id > 24 order by column_id;
select count(*) from dba_tab_columns where table_name = 'CDB_TRIGGERS' and column_name in ('TRIGGER_BODY', 'CON_ID');
select owner, object_name, object_type from dba_objects where object_name in ('CDB_USERS', 'CDB_CLUSTERS') order by 2, 3;
select inst_id, name from gv$diag_info where name = 'ADR Base' and 1 = 0;
create user zcu identified by "Zcu_12345";
grant create session to zcu;
connect zcu/Zcu_12345
select count(*) from cdb_users;
select count(*) from all_views where view_name = 'CDB_USERS';
connect / as sysdba
drop user zcu;
