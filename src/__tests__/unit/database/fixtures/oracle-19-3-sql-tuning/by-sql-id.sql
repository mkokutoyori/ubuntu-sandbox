set define off tab off lines 200 pages 100
create user zru identified by "Zru_pass1" quota unlimited on users;
grant create session, create table, select any dictionary to zru;
connect zru/Zru_pass1
create table zt (id number, grp number);
select /* zidc */ * from zt;
declare n varchar2(100); begin n := dbms_sqltune.create_tuning_task(sql_id=>'0000000000000', task_name=>'ZT2'); end;
/
connect / as sysdba
grant advisor to zru;
connect zru/Zru_pass1
declare n varchar2(100); i varchar2(13); begin select sql_id into i from v$sql where sql_text like 'select /* zidc */%' and rownum=1; n := dbms_sqltune.create_tuning_task(sql_id=>i, task_name=>'ZT3',scope=>'ZORG'); end;
/
declare n varchar2(100); i varchar2(13); begin select sql_id into i from v$sql where sql_text like 'select /* zidc */%' and rownum=1; n := dbms_sqltune.create_tuning_task(sql_id=>i, task_name=>'ZT3',time_limit=>-1); end;
/
declare n varchar2(100); i varchar2(13); begin select sql_id into i from v$sql where sql_text like 'select /* zidc */%' and rownum=1; n := dbms_sqltune.create_tuning_task(sql_id=>i, task_name=>'ZT3'); end;
/
declare n varchar2(100); i varchar2(13); begin select sql_id into i from v$sql where sql_text like 'select /* zidc */%' and rownum=1; n := dbms_sqltune.create_tuning_task(sql_id=>i, task_name=>'ZT3'); end;
/
exec dbms_sqltune.execute_tuning_task('ZT3')
select dbms_sqltune.report_tuning_task('ZT3','TEXT','TYPICAL','ZORG') r from dual;
select dbms_sqltune.report_tuning_task('ZT3','ZORG') r from dual;
select dbms_sqltune.script_tuning_task('ZT3','ZORG') r from dual;
select dbms_sqltune.report_tuning_task('ZT3', execution_name=>'ZORG') r from dual;
select dbms_sqltune.report_tuning_task(task_name=>'ZT3', owner_name=>'SYSTEM') r from dual;
exec dbms_advisor.resume_task('NOPE')
connect / as sysdba
drop user zru cascade;
