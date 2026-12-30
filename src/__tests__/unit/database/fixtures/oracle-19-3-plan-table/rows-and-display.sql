set lines 200 pages 200 tab off long 300
column object_name format a14
column operation format a20
column options format a14
column object_owner format a6
column object_alias format a14
column object_node format a5
column object_type format a14
column optimizer format a10
column access_predicates format a20
column filter_predicates format a20
column projection format a50
column qblock_name format a10
column remarks format a5
column statement_id format a5
column other_tag format a5
column distribution format a5
column partition_start format a5
column partition_stop format a5
column owner format a6
column table_name format a12
column grantee format a8
column privilege format a16
column segment_name format a16
create user zcu identified by "Zcu_12345" quota unlimited on users;
grant create session, create table, select any dictionary to zcu;
connect zcu/Zcu_12345
create table t (id number constraint t_pk primary key, n varchar2(10), d date);
insert into t select level, 'n'||level, sysdate from dual connect by level <= 50;
commit;
exec dbms_stats.gather_table_stats(user, 'T')
explain plan set statement_id = 'S1' for select n from t x where id between 5 and 9 and n like 'n%' order by d;
select count(*) from v$transaction t, v$session s where s.taddr = t.addr and s.sid = sys_context('userenv','sid');
select statement_id, id, parent_id, depth, position, search_columns sc, cost, cardinality card, bytes, io_cost, temp_space, time from plan_table order by id;
select id, operation, options, object_owner, object_name, object_type, optimizer from plan_table order by id;
select id, access_predicates, filter_predicates from plan_table order by id;
select id, remarks, object_node, other_tag, partition_start, partition_stop, partition_id, distribution, other from plan_table order by id;
select id, case when other_xml is null then 'null' else 'xml' end x, case when timestamp > sysdate - 1 then 'now' end ts, case when plan_id > 0 then 'positive' end pid from plan_table order by id;
explain plan set statement_id = 'S1' for select * from t;
select count(*), count(distinct plan_id) from plan_table where statement_id = 'S1';
select plan_table_output from table(dbms_xplan.display('PLAN_TABLE', 'S1', 'basic'));
delete from plan_table where id = 1;
select plan_table_output from table(dbms_xplan.display('PLAN_TABLE', 'S1', 'basic'));
update plan_table set object_name = 'ZORG' where object_name is not null;
explain plan for select * from t where id = 3;
update plan_table set object_name = 'ZORG', cost = 77 where object_name is not null;
select plan_table_output from table(dbms_xplan.display);
select plan_table_output from table(dbms_xplan.display('SYS.PLAN_TABLE$', null, 'basic'));
rollback;
select plan_table_output from table(dbms_xplan.display);
@?/rdbms/admin/utlxplan
explain plan for select * from t where id = 3;
select count(*) from plan_table;
select count(*) from sys.plan_table$;
rename plan_table to mine;
explain plan into mine for select * from t;
select count(*) from mine;
select plan_table_output from table(dbms_xplan.display('MINE', null, 'basic'));
explain plan into zorg for select * from t;
explain plan into t for select * from t;
explain plan into zorg.mine for select * from t;
create table small (statement_id varchar2(30), plan_id number, operation varchar2(30));
explain plan into small for select * from t;
insert into plan_table (id, operation) values (0, 'HAND');
select id, operation, plan_id from plan_table;
select plan_table_output from table(dbms_xplan.display);
connect / as sysdba
select grantee, privilege, grantable from dba_tab_privs where table_name = 'PLAN_TABLE$' order by 1, 2;
select owner, table_name, temporary, duration, tablespace_name, pct_free from dba_tables where table_name = 'PLAN_TABLE$';
select object_type, count(*) from dba_objects where object_name in ('PLAN_TABLE', 'PLAN_TABLE$') group by object_type order by 1;
drop user zcu cascade;
