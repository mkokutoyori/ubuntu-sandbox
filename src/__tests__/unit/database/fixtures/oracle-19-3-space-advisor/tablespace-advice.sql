set define off tab off serveroutput on lines 200 pages 100
create tablespace zmvts datafile '/opt/oracle/oradata/ORCL/zmvts.dbf' size 60m;
create user zmv identified by "Zmv#2026x" quota unlimited on users quota unlimited on zmvts default tablespace zmvts;
grant create session, create table to zmv;
connect zmv/"Zmv#2026x"
set serveroutput on lines 200 pages 100
declare o number; begin dbms_advisor.create_object('S','TABLE','ZMV','ZI',null,null,null,o); end;
/
exec dbms_advisor.execute_task(null)
connect / as sysdba
grant advisor to zmv;
connect zmv/"Zmv#2026x"
set serveroutput on lines 200 pages 100
create table zbig enable row movement as select level id, rpad('x',500,'x') t from dual connect by level <= 40000;
create index zbigi on zbig(t,id);
delete from zbig;
commit;
create table zsmall as select level id from dual connect by level <= 10;
exec dbms_advisor.create_task('Segment Advisor','A')
exec dbms_advisor.create_task('Segment Advisor','B')
exec dbms_advisor.update_task_attributes('A','B')
exec dbms_advisor.update_task_attributes('A',null,'only a description')
col d for a30
col error_message for a40
col attr4 for a10
col task_name for a20
select task_name, description d from user_advisor_tasks order by 1;
declare o number; begin dbms_advisor.create_object('A','TABLESPACE','ZMVTS',null,null,null,null,o); dbms_output.put_line(o); end;
/
exec dbms_advisor.set_task_parameter('A','RECOMMEND_ALL','TRUE')
exec dbms_advisor.execute_task('A')
col type for a14
col attr1 for a30
col attr2 for a30
col attr3 for a10
col message for a110
select object_id, type, attr1, attr2, attr3, attr4 from user_advisor_objects where task_name = 'A' order by 1;
select finding_id, object_id, type, regexp_replace(message,'\d+ bytes','n bytes') message from user_advisor_findings where task_name = 'A' order by 1;
declare o number; begin dbms_advisor.create_object('A','TABLE','ZMV','ZSMALL',null,null,null,o); dbms_output.put_line(o); end;
/
select object_id, type_id, type, attr1, attr2, attr4 from user_advisor_objects where task_name = 'A' order by 1;
declare o number; begin dbms_advisor.create_object('B','table','ZMV','ZSMALL',null,null,null,o); dbms_output.put_line(o); end;
/
declare o number; begin dbms_advisor.create_object('B','TABLE','zmv','zsmall',null,null,null,o); dbms_output.put_line(o); end;
/
exec dbms_advisor.execute_task('B')
select status, error_message from user_advisor_tasks where task_name = 'B';
select task_name, status, error_message from user_advisor_log order by 1;
select object_id, type_id, type, attr1, attr2, attr4 from user_advisor_objects where task_name = 'B' order by 1;
exec dbms_advisor.execute_task('B')
exec dbms_advisor.reset_task('B')
declare o number; begin dbms_advisor.create_object('B','TABLE','SYS','OBJ$',null,null,null,o); dbms_output.put_line(o); end;
/
exec dbms_advisor.execute_task('B')
connect / as sysdba
drop user zmv cascade;
drop tablespace zmvts including contents and datafiles;
