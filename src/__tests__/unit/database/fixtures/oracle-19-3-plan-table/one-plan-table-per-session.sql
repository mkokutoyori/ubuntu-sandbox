set lines 150 pages 200 tab off
column object_name format a14
column operation format a20
column options format a12
column owner format a8
column table_name format a14
column plan_id format 999
create user zcu identified by "Zcu_12345" quota unlimited on users;
grant create session, create table, select any dictionary to zcu;
connect zcu/Zcu_12345
create table t (id number constraint t_pk primary key, n varchar2(10));
select count(*) from plan_table;
explain plan for select * from t where id = 1;
explain plan set statement_id = 'S2' for select n from t order by n;
select statement_id, id, parent_id, depth, position, operation, options, object_owner, object_name from plan_table order by plan_id, id;
desc plan_table
select owner, synonym_name, table_owner, table_name from dba_synonyms where synonym_name = 'PLAN_TABLE';
select owner, table_name, temporary, duration from dba_tables where table_name like 'PLAN_TABLE%';
rollback;
select count(*) from plan_table;
explain plan for select * from t;
commit;
select count(*) from plan_table;
delete from plan_table;
select count(*) from plan_table;
select * from table(dbms_xplan.display);
explain plan for select * from t;
truncate table plan_table;
connect zcu/Zcu_12345
select count(*) from plan_table;
create table plan_table (statement_id varchar2(30));
explain plan for select * from t;
drop table plan_table;
connect / as sysdba
explain plan for select * from dual;
select operation, object_name from plan_table;
select count(*) from sys.plan_table$;
drop user zcu cascade;
