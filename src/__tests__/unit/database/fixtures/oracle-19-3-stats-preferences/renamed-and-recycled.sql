column table_name format a30
column index_name format a30
column column_name format a30
column preference_value format a30
create user zcu identified by "Zcu_12345" default tablespace users quota unlimited on users;
grant create session, create table to zcu;
connect zcu/Zcu_12345
create table t (a number);
create index ti on t (a);
insert into t values (1);
commit;
execute dbms_stats.gather_table_stats(user, 'T')
execute dbms_stats.set_table_prefs(user, 'T', 'STALE_PERCENT', '50')
alter table t rename to u;
select table_name, num_rows from user_tables;
select table_name, preference_value from user_tab_stat_prefs;
select index_name, table_name, num_rows from user_indexes;
drop table u;
select table_name, preference_value from user_tab_stat_prefs;
create table u (a number);
select table_name, num_rows from user_tables;
select table_name, preference_value from user_tab_stat_prefs;
drop table u purge;
flashback table u to before drop;
select table_name, num_rows from user_tables;
select column_name, num_distinct from user_tab_col_statistics;
select table_name, preference_value from user_tab_stat_prefs;
create table v (b number);
insert into v values (1);
commit;
execute dbms_stats.gather_schema_stats(user, options => 'GATHER STALE')
select table_name, num_rows from user_tables order by 1;
execute dbms_stats.gather_schema_stats(user, options => 'GATHER EMPTY')
select table_name, num_rows from user_tables order by 1;
connect / as sysdba
drop user zcu cascade;
