set define off tab off serveroutput on lines 160 pages 100
create user zmv identified by "Zmv#2026x";
grant create session to zmv;
connect zmv/"Zmv#2026x"
set serveroutput on lines 160
exec dbms_advisor.create_task('A','B')
exec dbms_advisor.delete_task('B')
exec dbms_advisor.execute_task('B')
exec dbms_advisor.reset_task('B')
exec dbms_advisor.cancel_task('B')
exec dbms_advisor.interrupt_task('B')
exec dbms_advisor.resume_task('B')
exec dbms_advisor.set_task_parameter('B','X','Y')
exec dbms_advisor.mark_recommendation('B',1,'ACCEPT')
exec dbms_advisor.update_task_attributes('B','C')
select dbms_advisor.get_task_report('B') r from dual;
declare t varchar2(30); begin t := dbms_sqltune.create_tuning_task(sql_text => 'select 1 from dual'); end;
/
exec dbms_sqltune.execute_tuning_task('B')
exec dbms_sqltune.drop_tuning_task('B')
exec dbms_sqltune.reset_tuning_task('B')
exec dbms_sqltune.set_tuning_task_parameter('B','TIME_LIMIT',10)
select dbms_sqltune.report_tuning_task('B') r from dual;
select dbms_sqltune.script_tuning_task('B') r from dual;
select count(*) from user_advisor_tasks;
connect / as sysdba
grant advisor to zmv;
connect zmv/"Zmv#2026x"
set serveroutput on lines 160
exec dbms_advisor.create_task('A','B')
exec dbms_advisor.create_task('Zorglub Advisor','B')
exec dbms_advisor.delete_task('B')
exec dbms_advisor.execute_task('B')
exec dbms_advisor.reset_task('B')
exec dbms_advisor.cancel_task('B')
exec dbms_advisor.interrupt_task('B')
exec dbms_advisor.resume_task('B')
exec dbms_advisor.set_task_parameter('B','X','Y')
exec dbms_advisor.mark_recommendation('B',1,'ACCEPT')
exec dbms_advisor.update_task_attributes('B','C')
select dbms_advisor.get_task_report('B') r from dual;
exec dbms_advisor.create_task('Segment Advisor','SEG')
exec dbms_advisor.create_task('Segment Advisor','SEG')
declare o number; begin dbms_advisor.create_object('NOPE','TABLE','ZMV','ZI',null,null,null,o); end;
/
declare o number; begin dbms_advisor.create_object('SEG','ZORGLUB','ZMV','ZI',null,null,null,o); end;
/
exec dbms_advisor.set_task_parameter('SEG','ZORGLUB','TRUE')
exec dbms_advisor.mark_recommendation('SEG',1,'ACCEPT')
exec dbms_advisor.cancel_task('SEG')
exec dbms_advisor.interrupt_task('SEG')
select dbms_advisor.get_task_report('SEG') r from dual;
exec dbms_advisor.execute_task('SEG')
exec dbms_advisor.execute_task('SEG')
select dbms_advisor.get_task_report('SEG') r from dual;
exec dbms_advisor.update_task_attributes('SEG','OTHER','a description')
exec dbms_advisor.set_task_parameter('SEG','RECOMMEND_ALL','TRUE')
exec dbms_advisor.reset_task('SEG')
exec dbms_advisor.update_task_attributes('SEG','OTHER','a description')
col task_name for a20
col description for a30
select task_name, description from user_advisor_tasks;
declare i number; n varchar2(30) := 'GIVEN'; begin dbms_advisor.create_task('Segment Advisor', i, n, 'my text'); dbms_output.put_line(n); end;
/
connect / as sysdba
drop user zmv cascade;
