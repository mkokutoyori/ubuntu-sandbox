set lines 170 pages 100
col table_name format a12
col cluster_name format a12
col cluster_owner format a14
set serveroutput on
create user zcu identified by "Zcu_12345" default tablespace users quota unlimited on users;
grant create session, create table, create cluster to zcu;
create cluster system.zcl (d number(4), s varchar2(5));
create index system.zcli on cluster system.zcl;
create table system.zt1 (d number(4), s varchar2(5)) cluster system.zcl (d, s);
create table system.zt0 (d number(4), s varchar2(5));
insert into system.zt1 values (1, 'a');
commit;
select table_name, cluster_name, cluster_owner, pct_free, pct_used, ini_trans, max_trans from dba_tables where owner = 'SYSTEM' and table_name in ('ZT0', 'ZT1') order by 1;
/
begin
  for r in (select * from dba_tab_columns where owner='SYSTEM' and table_name in ('ZCL') order by column_id) loop
    dbms_output.put_line(r.table_name || ' ' || r.column_name || ' ' || r.data_type || ' ' || r.data_length || ' ' || r.data_precision || ' ' || r.nullable || ' ' || r.column_id || ' ' || r.char_length || ' ' || r.char_used);
  end loop;
  for r in (select * from dba_indexes where owner='SYSTEM' and index_name = 'ZCLI') loop
    dbms_output.put_line(r.tablespace_name || ' ' || r.pct_free || ' ' || r.ini_trans || ' ' || r.blevel || ' ' || r.num_rows || ' ' || r.last_analyzed || ' ' || r.logging || ' ' || r.degree || ' ' || r.generated || ' ' || r.segment_created || ' ' || r.initial_extent || ' ' || r.global_stats || ' ' || r.visibility);
  end loop;
end;
/
truncate table system.zt1;
rename zt1 to zt2;
lock table system.zcl in exclusive mode;
connect zcu/Zcu_12345
create cluster zcu.mine (a number) hashkeys 5;
create table sys_like (a number) cluster mine (a);
create table t2 (d number(4), s varchar2(5)) cluster system.zcl (d, s);
insert into sys_like values (3);
select object_name || ' ' || object_type from user_objects order by 1;
select cluster_name from all_clusters where owner = 'SYSTEM';
select table_name || ' ' || cluster_name from user_tables order by 1;
connect / as sysdba
grant create any table to zcu;
connect zcu/Zcu_12345
create table t2 (d number(4), s varchar2(5)) cluster system.zcl (d, s);
connect / as sysdba
revoke create any table from zcu;
grant create any cluster to zcu;
connect zcu/Zcu_12345
create table t2 (d number(4), s varchar2(5)) cluster system.zcl (d, s);
connect / as sysdba
drop user zcu;
drop user zcu cascade;
drop cluster system.zcl including tables;
drop table system.zt0 purge;
