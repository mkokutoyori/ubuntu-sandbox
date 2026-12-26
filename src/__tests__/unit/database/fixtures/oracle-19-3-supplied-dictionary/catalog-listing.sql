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
col tname format a8
col clusterid format 999
create user zcu identified by "Zcu_12345" default tablespace users quota unlimited on users;
grant create session, create table, create view, create synonym, create sequence, create procedure, create cluster, create materialized view to zcu;
connect zcu/Zcu_12345
create table t1 (a number primary key, b varchar2(5));
create table t2 (a number);
create view v1 as select * from t1;
create synonym s1 for t1;
create sequence q1;
create cluster c1 (a number);
create table t3 (a number) cluster c1 (a);
create materialized view m1 as select * from t1;
create global temporary table g1 (a number);
create procedure p1 is begin null; end;
/
create table t4 (a number) partition by range (a) (partition p1 values less than (10));
drop table t2;
select substr(tname, 1, 4) tname, tabtype, clusterid from tab order by 1;
select substr(table_name, 1, 4) table_name, table_type from cat order by 1;
select substr(table_name, 1, 4) table_name, table_type from user_catalog order by 1;
select owner, substr(table_name, 1, 4) table_name, table_type from all_catalog where owner = 'ZCU' order by 2;
select owner, table_name, table_type from all_catalog where table_name in ('USER_TABLES', 'DBA_TABLES', 'DUAL') order by 1, 2;
desc cat
desc tab
desc user_catalog
desc all_catalog
desc dict
desc global_name
desc nls_session_parameters
desc session_context
desc role_sys_privs
select column_name, data_length from all_tab_columns where table_name = 'NLS_SESSION_PARAMETERS' order by column_id;
connect / as sysdba
select owner, substr(table_name, 1, 4) table_name, table_type from dba_catalog where owner = 'ZCU' order by 2;
desc database_properties
desc dba_lock
desc unified_audit_trail
desc v$tempseg_usage
desc v$sort_usage
desc index_stats
desc audit_unified_policies
select count(*) from v$sort_usage where 1 = 0;
drop user zcu cascade;
