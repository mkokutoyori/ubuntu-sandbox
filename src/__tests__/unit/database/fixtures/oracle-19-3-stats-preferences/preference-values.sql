set lines 170 pages 100 tab off
create user zcu identified by "Zcu_12345" quota unlimited on users;
create table zcu.t (a number, b varchar2(10));
create table zcu.u (a number);
create index zcu.ti on zcu.t (a);
insert into zcu.t select mod(rownum, 3), 'x' from dual connect by level <= 100;
commit;
select count(*) from dba_tab_modifications where table_owner = 'ZCU';
execute dbms_stats.gather_table_stats('ZCU', 'T')
select num_rows, stale_stats, stattype_locked from dba_tab_statistics where owner = 'ZCU' order by table_name;
insert into zcu.t select mod(rownum, 3), 'x' from dual connect by level <= 15;
commit;
select inserts, updates, deletes from dba_tab_modifications where table_owner = 'ZCU';
select stale_stats from dba_tab_statistics where owner = 'ZCU' and table_name = 'T';
execute dbms_stats.flush_database_monitoring_info
select inserts, updates, deletes from dba_tab_modifications where table_owner = 'ZCU';
select stale_stats from dba_tab_statistics where owner = 'ZCU' and table_name = 'T';
execute dbms_stats.set_table_prefs('zcu', 't', 'stale_percent', '20')
select stale_stats from dba_tab_statistics where owner = 'ZCU' and table_name = 'T';
execute dbms_stats.set_table_prefs('ZCU', 'T', 'STALE_PERCENT', '14')
select stale_stats from dba_tab_statistics where owner = 'ZCU' and table_name = 'T';
execute dbms_stats.set_table_prefs('ZCU', 'T', 'METHOD_OPT', 'for columns size 254 a')
execute dbms_stats.gather_table_stats('ZCU', 'T')
column column_name format a10
select column_name, histogram, num_buckets from dba_tab_col_statistics where owner = 'ZCU' order by 1;
execute dbms_stats.set_table_prefs('ZCU', 'T', 'METHOD_OPT', 'bogus')
execute dbms_stats.set_table_prefs('ZCU', 'T', 'CASCADE', 'maybe')
execute dbms_stats.set_table_prefs('ZCU', 'T', 'CASCADE', 'false')
execute dbms_stats.set_table_prefs('ZCU', 'T', 'DEGREE', 'x')
execute dbms_stats.set_table_prefs('ZCU', 'T', 'DEGREE', '4')
execute dbms_stats.set_table_prefs('ZCU', 'T', 'ESTIMATE_PERCENT', '200')
execute dbms_stats.set_table_prefs('ZCU', 'T', 'ESTIMATE_PERCENT', '50')
execute dbms_stats.set_table_prefs('ZCU', 'T', 'GRANULARITY', 'foo')
execute dbms_stats.set_table_prefs('ZCU', 'T', 'PUBLISH', 'foo')
execute dbms_stats.set_table_prefs('ZCU', 'T', 'INCREMENTAL', 'foo')
execute dbms_stats.set_table_prefs('ZCU', 'T', 'INCREMENTAL', 'true')
execute dbms_stats.set_table_prefs('ZCU', 'T', 'NO_INVALIDATE', 'foo')
execute dbms_stats.set_table_prefs('ZCU', 'T', 'OPTIONS', 'foo')
execute dbms_stats.set_table_prefs('ZCU', 'T', 'TABLE_CACHED_BLOCKS', '0')
execute dbms_stats.set_table_prefs('ZCU', 'T', 'TABLE_CACHED_BLOCKS', '5')
execute dbms_stats.set_table_prefs('ZCU', 'T', 'STALE_PERCENT', '-1')
execute dbms_stats.set_table_prefs('ZCU', 'T', 'STALE_PERCENT', null)
execute dbms_stats.set_table_prefs('ZCU', 'T', 'CONCURRENT', 'ALL')
execute dbms_stats.set_table_prefs('ZCU', 'T', 'AUTOSTATS_TARGET', 'ALL')
column preference_value format a30
column preference_name format a30
column table_name format a6
select table_name, preference_name, preference_value from dba_tab_stat_prefs where owner = 'ZCU' order by 1, 2;
execute dbms_stats.set_schema_prefs('ZCU', 'STALE_PERCENT', '30')
execute dbms_stats.set_schema_prefs('NOBODY', 'STALE_PERCENT', '30')
select table_name, preference_name, preference_value from dba_tab_stat_prefs where owner = 'ZCU' order by 1, 2;
execute dbms_stats.delete_schema_prefs('ZCU', 'STALE_PERCENT')
execute dbms_stats.delete_table_prefs('ZCU', 'T', 'NOSUCH')
select table_name, preference_name, preference_value from dba_tab_stat_prefs where owner = 'ZCU' order by 1, 2;
execute dbms_stats.set_global_prefs('STALE_PERCENT', 'abc')
execute dbms_stats.set_global_prefs('NOSUCH', '1')
execute dbms_stats.set_global_prefs('CONCURRENT', 'foo')
execute dbms_stats.set_global_prefs('AUTOSTATS_TARGET', 'foo')
execute dbms_stats.set_global_prefs('STALE_PERCENT', '12')
select dbms_stats.get_prefs('STALE_PERCENT', 'ZCU', 'U') p from dual;
select dbms_stats.get_prefs('stale_percent') p from dual;
execute dbms_stats.set_global_prefs('STALE_PERCENT', null)
select dbms_stats.get_prefs('STALE_PERCENT') p from dual;
drop table zcu.t purge;
create table zcu.t (a number);
select table_name, preference_name, preference_value from dba_tab_stat_prefs where owner = 'ZCU' order by 1, 2;
execute dbms_stats.gather_index_stats('ZCU', 'TI')
drop user zcu cascade;
