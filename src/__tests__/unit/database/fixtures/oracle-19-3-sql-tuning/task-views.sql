set define off tab off long 1000000 longchunksize 32767 lines 200 pages 0 trimspool on feedback off
create user zru identified by "Zru_pass1" quota unlimited on users;
grant create session, create table, create procedure, advisor, analyze any to zru;
connect zru/Zru_pass1
create table zt (id number, grp number, txt varchar2(40), code varchar2(10), d date);
insert into zt select level, mod(level,100), rpad('x',40,'x'), to_char(mod(level,18000)), date '2020-01-01'+mod(level,1000) from dual connect by level<=20000;
create table zd (gid number constraint zd_pk primary key, name varchar2(20));
insert into zd select level-1, 'g'||level from dual connect by level<=100;
commit;
exec dbms_stats.gather_table_stats(user,'ZT')
set pages 100 lines 200 feedback on serveroutput on
column message format a90
column attr1 format a22
column attr2 format a10
column attr3 format a10
column attr4 format a10
column a5 format a20
column a6 format a20
column command format a26
column task_name format a10
column description format a12
column advisor_name format a20
column v format a30
column name format a24
column parameter_value format a20
column parameter_name format a26
column type format a16
column finding_name format a28
column execution_type format a10
exec dbms_output.put_line(dbms_sqltune.create_tuning_task(sql_text=>'select id from zt where grp = 1 union select gid from zd where gid = 2', task_name=>'ZT1', time_limit=>30, description=>'essai'))
select task_name, advisor_name, status, description, how_created, recommendation_count, advisor_id, status# from user_advisor_tasks;
select count(*) from user_advisor_executions;
exec dbms_sqltune.execute_tuning_task('ZT1')
select task_name, advisor_name, status, execution_type, how_created, pct_completion_time, source, read_only, system_task, status# from user_advisor_tasks;
select finding_id, finding_name, type, type_id, parent, object_id, impact, filtered, flags, message from user_advisor_findings order by 1;
select rec_id, finding_id, type, rank, benefit, flags, filtered, rec_type_id from user_advisor_recommendations order by 1;
select rec_id, action_id, object_id, command, command_id, flags, replace(attr1, substr(attr1,instr(attr1,'_')+2,4), 'TASK') attr1, attr2, attr3, attr4, to_char(attr5) a5, to_char(attr6) a6 from user_advisor_actions order by 1,2;
select action_id, num_attr1, num_attr2, num_attr3, num_attr4, num_attr5, filtered, result_status, message from user_advisor_actions order by 1;
select rec_id, rationale_id, impact, object_id, type, message from user_advisor_rationale order by 1, 2;
select execution_type, requested_dop, actual_dop, concurrent_execution, advisor_name, advisor_id, status, status# from user_advisor_executions;
select parameter_name, parameter_value, parameter_type, is_default, is_output, is_modifiable_anytime from user_advisor_parameters order by 1;
set long 100000 longchunksize 1000 pages 0 feedback off
select regexp_replace(dbms_sqltune.script_tuning_task('ZT1'), 'IDX\$\$_[0-9A-F]{4}', 'IDX$$_TASK') s from dual;
select regexp_replace(dbms_sqltune.script_tuning_task('ZT1','INDEXES'), 'IDX\$\$_[0-9A-F]{4}', 'IDX$$_TASK') s from dual;
select regexp_replace(dbms_sqltune.script_tuning_task('ZT1','STATISTICS'), 'IDX\$\$_[0-9A-F]{4}', 'IDX$$_TASK') s from dual;
select dbms_sqltune.script_tuning_task('ZT1','PROFILES') s from dual;
create or replace function zn(r clob) return clob is x clob := r; begin
 x := regexp_replace(x, 'IDX\$\$_[0-9A-F]{4}', 'IDX$$_TASK'); x := regexp_replace(x, 'Plan hash value: [0-9]+', 'Plan hash value: n');
 x := regexp_replace(x, '(Started at|Completed at) +: [0-9/: ]+', '\1: date'); x := regexp_replace(x, 'EXEC_[0-9]+', 'EXEC_n'); x := regexp_replace(x, 'Tuning Task ID     : [0-9]+', 'Tuning Task ID     : n');
 return x; end;
/
column r format a130
select zn(dbms_sqltune.report_tuning_task('ZT1')) r from dual;
select zn(dbms_sqltune.report_tuning_task('ZT1','TEXT','BASIC')) r from dual;
select zn(dbms_sqltune.report_tuning_task('ZT1','TEXT','TYPICAL','SUMMARY')) r from dual;
select zn(dbms_sqltune.report_tuning_task('ZT1','TEXT','TYPICAL','FINDINGS')) r from dual;
select zn(dbms_sqltune.report_tuning_task('ZT1','TEXT','TYPICAL','PLANS')) r from dual;
exec dbms_sqltune.execute_tuning_task('ZT1')
select zn(dbms_sqltune.report_tuning_task('ZT1','TEXT','TYPICAL','SUMMARY')) r from dual;
exec dbms_sqltune.reset_tuning_task('ZT1')
exec dbms_sqltune.execute_tuning_task('ZT1')
select zn(dbms_sqltune.report_tuning_task('ZT1','TEXT','TYPICAL','SUMMARY')) r from dual;
exec dbms_sqltune.drop_tuning_task('ZT1')
select count(*) from user_advisor_tasks;
connect / as sysdba
drop user zru cascade;
