set lines 170 pages 100 tab off
create user zcu identified by "Zcu_12345" quota unlimited on users;
create user zcv identified by "Zcv_12345";
create user zcw identified by "Zcw_12345";
grant create session, create table to zcu;
grant create session to zcv;
grant create session, analyze any to zcw;
create table zcu.t (a number);
connect zcv/Zcv_12345
execute dbms_stats.gather_schema_stats('ZCU')
execute dbms_stats.delete_schema_stats('ZCU')
execute dbms_stats.delete_table_prefs('ZCU', 'T', 'STALE_PERCENT')
execute dbms_stats.gather_index_stats('ZCU', 'NOPE')
connect zcw/Zcw_12345
execute dbms_stats.gather_database_stats
execute dbms_stats.gather_fixed_objects_stats
execute dbms_stats.lock_table_stats('ZCU', 'T', 'FOO')
execute dbms_stats.unlock_table_stats('ZCU', 'T', 'FOO')
execute dbms_stats.set_table_stats('ZCU', 'NOPE', numrows => 5)
execute dbms_stats.set_table_stats('ZCU', 'T', numrows => -5)
execute dbms_stats.lock_table_stats('ZCU', 'T')
execute dbms_stats.set_table_stats('ZCU', 'T', numrows => 5)
execute dbms_stats.delete_table_stats('ZCU', 'T')
execute dbms_stats.unlock_table_stats('ZCU', 'T')
execute dbms_stats.set_table_prefs('ZCU', 'T', 'STALE_PERCENT', '20')
execute dbms_stats.set_table_prefs('ZCU', 'T', 'STALE_PERCENT', 'abc')
execute dbms_stats.set_table_prefs('ZCU', 'T', 'NOSUCH', '1')
select dbms_stats.get_prefs('STALE_PERCENT', 'ZCU', 'T') p from dual;
select dbms_stats.get_prefs('STALE_PERCENT') p from dual;
select dbms_stats.get_prefs('METHOD_OPT') p from dual;
select dbms_stats.get_prefs('NOSUCH') p from dual;
select dbms_stats.get_prefs('STALE_PERCENT', 'ZCU', 'NOPE') p from dual;
execute dbms_stats.set_schema_prefs('ZCU', 'STALE_PERCENT', '30')
select dbms_stats.get_prefs('STALE_PERCENT', 'ZCU', 'T') p from dual;
execute dbms_stats.set_database_prefs('STALE_PERCENT', '10')
connect / as sysdba
column preference_value format a20
column preference_name format a20
column owner format a6
column table_name format a6
select owner, table_name, preference_name, preference_value from dba_tab_stat_prefs where owner = 'ZCU';
execute dbms_stats.delete_table_prefs('ZCU', 'T', 'STALE_PERCENT')
select owner, table_name, preference_name, preference_value from dba_tab_stat_prefs where owner = 'ZCU';
declare
  type names is table of varchar2(40);
  p names := names('CASCADE','CONCURRENT','DEGREE','ESTIMATE_PERCENT','GRANULARITY','INCREMENTAL','INCREMENTAL_LEVEL','INCREMENTAL_STALENESS','METHOD_OPT','NO_INVALIDATE','OPTIONS','PREFERENCE_OVERRIDES_PARAMETER','PUBLISH','STALE_PERCENT','STAT_CATEGORY','TABLE_CACHED_BLOCKS','WAIT_TIME_TO_UPDATE_STATS','AUTOSTATS_TARGET','GLOBAL_TEMP_TABLE_STATS','AUTO_STAT_EXTENSIONS','APPROXIMATE_NDV_ALGORITHM','AUTO_TASK_STATUS','AUTO_TASK_INTERVAL','AUTO_TASK_MAX_RUN_TIME','SYS_FLAGS','ROOT_TRIGGER_PDB','COORDINATOR_TRIGGER_SHARD');
begin
  dbms_output.enable;
  for i in 1 .. p.count loop
    begin dbms_output.put_line(p(i) || '=' || dbms_stats.get_prefs(p(i))); exception when others then dbms_output.put_line(p(i) || ' ' || sqlerrm); end;
  end loop;
end;
/
set serveroutput on
begin null; end;
/
drop user zcu cascade;
drop user zcv cascade;
drop user zcw cascade;
