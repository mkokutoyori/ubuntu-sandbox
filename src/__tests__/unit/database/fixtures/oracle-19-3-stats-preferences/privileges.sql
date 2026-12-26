set lines 170 pages 100 tab off
create user zcu identified by "Zcu_12345" quota unlimited on users;
create user zcv identified by "Zcv_12345";
create user zcw identified by "Zcw_12345";
grant create session, create table, create type, create procedure to zcu;
grant create session to zcv;
grant create session, analyze any to zcw;
create table zcu.t (a number);
execute dbms_stats.gather_table_stats('ZCU', 'NOPE')
execute dbms_stats.gather_table_stats('NOBODY', 'NOPE')
execute dbms_stats.gather_schema_stats('NOBODY')
execute dbms_stats.lock_table_stats('ZCU', 'NOPE')
execute dbms_stats.lock_table_stats('ZCU', 'T')
execute dbms_stats.gather_table_stats('ZCU', 'T')
execute dbms_stats.gather_system_stats('NOWORKLOAD')
connect zcv/Zcv_12345
execute dbms_stats.gather_schema_stats('ZCU')
execute dbms_stats.gather_table_stats('ZCU', 'T')
execute dbms_stats.gather_table_stats('ZCU', 'NOPE')
execute dbms_stats.gather_schema_stats('NOBODY')
execute dbms_stats.gather_schema_stats('SYS')
execute dbms_stats.gather_schema_stats('ZCV')
execute dbms_stats.unlock_table_stats('ZCU', 'T')
execute dbms_stats.set_table_prefs('ZCU', 'T', 'STALE_PERCENT', '10')
execute dbms_stats.set_schema_prefs('ZCU', 'STALE_PERCENT', '10')
execute dbms_stats.set_database_prefs('STALE_PERCENT', '10')
execute dbms_stats.delete_schema_stats('ZCU')
execute dbms_stats.gather_fixed_objects_stats
connect zcw/Zcw_12345
execute dbms_stats.flush_database_monitoring_info
execute dbms_stats.gather_table_stats('ZCU', 'NOPE')
execute dbms_stats.gather_table_stats('ZCU', 'T')
execute dbms_stats.unlock_table_stats('ZCU', 'T')
execute dbms_stats.gather_table_stats('ZCU', 'T')
execute dbms_stats.gather_schema_stats('ZCU')
execute dbms_stats.gather_table_stats('SYS', 'DUAL')
execute dbms_stats.gather_dictionary_stats
execute dbms_stats.gather_system_stats('NOWORKLOAD')
execute dbms_stats.set_global_prefs('STALE_PERCENT', '10')
execute dbms_stats.lock_table_stats('ZCU', 'NOPE')
connect zcu/Zcu_12345
connect / as sysdba
drop user zcu cascade;
drop user zcv cascade;
drop user zcw cascade;
