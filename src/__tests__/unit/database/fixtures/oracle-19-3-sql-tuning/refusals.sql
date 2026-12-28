set define off tab off long 1000000 longchunksize 1000 lines 200 pages 100 serveroutput on
create user zru identified by "Zru_pass1" quota unlimited on users;
grant create session, create table, advisor to zru;
connect zru/Zru_pass1
set serveroutput on feedback on
column r format a100
desc user_advisor_tasks
desc user_advisor_findings
desc user_advisor_recommendations
desc user_advisor_actions
desc user_advisor_rationale
desc user_advisor_parameters
desc user_advisor_executions
create table zt (id number, grp number);
declare n varchar2(100); begin n := dbms_sqltune.create_tuning_task(sql_text=>'select * from zt where id = 1', task_name=>'ZT1'); end;
/
declare n varchar2(100); begin n := dbms_sqltune.create_tuning_task(sql_text=>'select * from zt where id = 1', task_name=>'ZT1'); end;
/
exec dbms_output.put_line(dbms_sqltune.create_tuning_task('select 1 from dual'))
select dbms_sqltune.report_tuning_task('ZT1') r from dual;
select dbms_sqltune.report_tuning_task('NOPE') r from dual;
select dbms_sqltune.script_tuning_task('ZT1') r from dual;
select dbms_sqltune.script_tuning_task('NOPE') r from dual;
exec dbms_sqltune.interrupt_tuning_task('ZT1')
exec dbms_sqltune.cancel_tuning_task('ZT1')
exec dbms_sqltune.interrupt_tuning_task('NOPE')
exec dbms_sqltune.cancel_tuning_task('NOPE')
exec dbms_sqltune.resume_tuning_task('NOPE')
exec dbms_sqltune.reset_tuning_task('NOPE')
exec dbms_sqltune.execute_tuning_task('NOPE')
exec dbms_sqltune.drop_tuning_task('NOPE')
exec dbms_sqltune.drop_tuning_task(null)
exec dbms_sqltune.set_tuning_task_parameter('NOPE','MODE','LIMITED')
exec dbms_sqltune.set_tuning_task_parameter('ZT1','ZORG',60)
exec dbms_sqltune.set_tuning_task_parameter('ZT1','MODE','ZORG')
exec dbms_sqltune.set_tuning_task_parameter('ZT1','MODE','LIMITED')
exec dbms_sqltune.set_tuning_task_parameter('ZT1','TIME_LIMIT',60)
select parameter_name, parameter_value from user_advisor_parameters where parameter_name in ('TIME_LIMIT','MODE') order by 1;
exec dbms_sqltune.execute_tuning_task('ZT1', 'E2')
exec dbms_sqltune.execute_tuning_task('ZT1', 'E2')
select execution_name, execution_type, status from user_advisor_executions;
select dbms_sqltune.report_tuning_task('ZT1','TEXT','ZORG') r from dual;
exec dbms_advisor.execute_task('NOPE')
exec dbms_advisor.delete_task('NOPE')
exec dbms_advisor.reset_task('NOPE')
exec dbms_advisor.set_task_parameter('NOPE','MODE','LIMITED')
exec dbms_advisor.cancel_task('NOPE')
exec dbms_advisor.interrupt_task('NOPE')
exec dbms_advisor.reset_task('ZT1')
exec dbms_advisor.set_task_parameter('ZT1','TIME_LIMIT',90)
exec dbms_advisor.execute_task('ZT1')
select count(*) from user_advisor_executions;
exec dbms_advisor.delete_task('ZT1')
declare n varchar2(100); begin n := dbms_sqltune.create_tuning_task(sql_id=>'0000000000000', task_name=>'ZT2'); end;
/
declare n varchar2(100); begin n := dbms_sqltune.create_tuning_task(sql_text=>null, task_name=>'ZT2'); end;
/
declare n varchar2(100); begin n := dbms_sqltune.create_tuning_task(sql_text=>'select 1 from dual', task_name=>'ZT2', scope=>'ZORG'); end;
/
declare n varchar2(100); begin n := dbms_sqltune.create_tuning_task(sql_text=>'select 1 from dual', task_name=>'ZT2', time_limit=>-1); end;
/
declare n varchar2(100); begin n := dbms_sqltune.create_tuning_task(sql_text=>'select 1 from dual', task_name=>'ZT2', user_name=>'NOPE'); end;
/
connect / as sysdba
revoke advisor from zru;
connect zru/Zru_pass1
declare n varchar2(100); begin n := dbms_sqltune.create_tuning_task(sql_text=>'select 1 from dual', task_name=>'ZT1'); end;
/
connect / as sysdba
drop user zru cascade;
select count(*) from dba_advisor_tasks where owner = 'ZRU';
