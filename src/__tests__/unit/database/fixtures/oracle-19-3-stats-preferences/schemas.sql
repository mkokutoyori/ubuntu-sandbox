set lines 170 pages 100 tab off
execute dbms_stats.set_global_prefs('DEGREE', null)
execute dbms_stats.set_global_prefs('TABLE_CACHED_BLOCKS', null)
create user zcu identified by "Zcu_12345" quota unlimited on users;
create user zcv identified by "Zcv_12345";
grant create session, create table to zcu;
grant create session to zcv;
create table zcu.t (a number, b varchar2(10));
create table zcu.t2 (a number);
execute dbms_stats.set_global_prefs('AUTO_TASK_INTERVAL', 'x')
execute dbms_stats.set_global_prefs('AUTO_TASK_MAX_RUN_TIME', 'x')
execute dbms_stats.set_global_prefs('SYS_FLAGS', 'x')
execute dbms_stats.set_global_prefs('ROOT_TRIGGER_PDB', 'x')
execute dbms_stats.set_global_prefs('COORDINATOR_TRIGGER_SHARD', 'x')
execute dbms_stats.set_table_prefs('ZCU', 'T', 'DEGREE', 'dbms_stats.auto_degree')
execute dbms_stats.set_table_prefs('ZCU', 'T', 'DEGREE', 'dbms_stats.default_degree')
execute dbms_stats.set_table_prefs('ZCU', 'T', 'DEGREE', 'null')
execute dbms_stats.set_table_prefs('ZCU', 'T', 'DEGREE', 'auto_degree')
execute dbms_stats.set_table_prefs('ZCU', 'T', 'ESTIMATE_PERCENT', 'dbms_stats.auto_sample_size')
execute dbms_stats.set_table_prefs('ZCU', 'T', 'ESTIMATE_PERCENT', null)
execute dbms_stats.set_table_prefs('ZCU', 'T', 'METHOD_OPT', null)
execute dbms_stats.set_table_prefs('ZCU', 'T', 'TABLE_CACHED_BLOCKS', 'dbms_stats.auto_table_cached_blocks')
execute dbms_stats.set_table_prefs('ZCU', 'T', 'INCREMENTAL_STALENESS', 'use_stale_percent, use_locked_stats')
execute dbms_stats.set_table_prefs('ZCU', 'T', 'STAT_CATEGORY', 'object_stats,synopses')
execute dbms_stats.set_table_prefs('ZCU', 'T', 'PUBLISH', 'null')
execute dbms_stats.set_table_prefs('ZCU', 'T', 'CASCADE', 'null')
column preference_value format a40
column preference_name format a30
select preference_name, '[' || preference_value || ']' preference_value from dba_tab_stat_prefs where owner = 'ZCU' order by 1;
execute dbms_stats.set_table_prefs('ZCU', 'T', 'DEGREE', '4')
execute dbms_stats.set_schema_prefs('ZCU', 'METHOD_OPT', 'bogus')
execute dbms_stats.set_schema_prefs('ZCU', 'INCREMENTAL_LEVEL', 'foo')
execute dbms_stats.set_schema_prefs('ZCU', 'DEGREE', 'x')
execute dbms_stats.set_database_prefs('INCREMENTAL_LEVEL', 'foo')
connect zcv/Zcv_12345
execute dbms_stats.delete_schema_prefs('ZCU', 'STALE_PERCENT')
execute dbms_stats.delete_schema_prefs('ZCU', 'NOSUCH')
execute dbms_stats.delete_schema_prefs('NOBODY', 'DEGREE')
execute dbms_stats.delete_database_prefs('STALE_PERCENT')
execute dbms_stats.set_table_prefs('ZCU', 'NOPE', 'DEGREE', '1')
execute dbms_stats.delete_schema_stats('NOBODY')
execute dbms_stats.delete_schema_stats('ZCV')
execute dbms_stats.delete_database_stats
execute dbms_stats.delete_index_stats('ZCU', 'NOPE')
execute dbms_stats.delete_column_stats('ZCU', 'T', 'A')
execute dbms_stats.lock_schema_stats('ZCU')
execute dbms_stats.unlock_schema_stats('ZCU')
select dbms_stats.get_prefs('DEGREE', 'ZCU', 'T') p from dual;
select dbms_stats.get_prefs('DEGREE') p from dual;
variable p varchar2(30)
execute :p := dbms_stats.get_prefs('NOSUCH')
execute :p := dbms_stats.get_prefs('degree')
print p
connect zcu/Zcu_12345
execute dbms_stats.set_table_prefs(user, 'T', 'DEGREE', '6')
execute dbms_stats.set_table_prefs(null, 'T', 'DEGREE', '8')
select dbms_stats.get_prefs('DEGREE', 'ZCU', 'T') p from dual;
select dbms_stats.get_prefs('DEGREE', null, 'T') p from dual;
select table_name, preference_name, preference_value from user_tab_stat_prefs order by 1, 2;
execute dbms_stats.lock_schema_stats(user)
select table_name, stattype_locked from user_tab_statistics order by 1;
execute dbms_stats.gather_schema_stats(user)
execute dbms_stats.unlock_schema_stats(user)
select table_name, stattype_locked, last_analyzed from user_tab_statistics order by 1;
execute dbms_stats.gather_schema_stats(user)
select table_name, num_rows from user_tab_statistics order by 1;
execute dbms_stats.delete_column_stats(user, 'T', 'A')
execute dbms_stats.delete_column_stats(user, 'T', 'ZZ')
select column_name from user_tab_col_statistics where table_name = 'T' order by 1;
execute dbms_stats.delete_schema_stats(user)
select table_name, num_rows from user_tab_statistics order by 1;
connect / as sysdba
drop user zcu cascade;
drop user zcv cascade;
