set lines 150 pages 0 tab off feedback off long 5000 serveroutput on
create user zjob identified by z quota unlimited on users;
grant create session to zjob;
connect zjob/z
set lines 150 pages 0 tab off feedback off long 5000 serveroutput on
variable j number
exec dbms_job.submit(:j,'null;',sysdate+1);
connect / as sysdba
grant create job to zjob;
connect zjob/z
set lines 150 pages 0 tab off feedback off long 5000 serveroutput on
variable j number
exec dbms_job.submit(:j,'null;',sysdate+1);
commit;
select log_user||' '||priv_user||' '||what from user_jobs;
connect / as sysdba
set lines 150 pages 0 tab off feedback off long 5000 serveroutput on
variable j number
begin select job into :j from dba_jobs where priv_user='ZJOB'; end;
/
select count(*) from user_jobs where job=:j;
exec dbms_job.what(:j,'null; null;');
exec dbms_job.isubmit(4242,'null;',sysdate+1);
commit;
connect zjob/z
set lines 150 pages 0 tab off feedback off long 5000 serveroutput on
select what from user_jobs;
exec dbms_job.remove(4242);
connect / as sysdba
set lines 150 pages 0 tab off feedback off long 5000 serveroutput on
exec dbms_scheduler.drop_job('ZJOB.DBMS_JOB$_'||4242);
begin for r in (select job from dba_jobs) loop dbms_job.remove(r.job); end loop; commit; end;
/
select count(*) from dba_jobs;
drop user zjob cascade;
