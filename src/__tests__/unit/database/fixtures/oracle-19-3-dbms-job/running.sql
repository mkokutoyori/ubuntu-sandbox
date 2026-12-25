set lines 150 pages 0 tab off feedback off long 5000 serveroutput on
variable j number
create table job_marks(w varchar2(200));
exec dbms_job.submit(:j,'insert into job_marks values(job_name||''|''||job_owner||''|''||user||''|''||next_date);',sysdate+1,'sysdate+1');
exec dbms_job.run(:j);
rollback;
select w from job_marks;
select broken||' '||failures||' '||round(cast(next_date as date)-sysdate)||' '||last_date from user_jobs;
select run_count||' '||failure_count||' '||state from user_scheduler_jobs where job_name='DBMS_JOB$_'||:j;
select status||' '||error# from user_scheduler_job_run_details where job_name='DBMS_JOB$_'||:j;
exec dbms_job.what(:j,'broken := true; next_date := sysdate+9;');
exec dbms_job.run(:j);
select broken||' '||round(cast(next_date as date)-sysdate) from user_jobs;
exec dbms_job.what(:j,'raise_application_error(-20001,''oups'');');
exec dbms_job.run(:j);
exec dbms_job.what(:j,'zorg;');
exec dbms_job.run(:j);
exec dbms_job.what(:j,'null');
exec dbms_job.run(:j);
exec dbms_job.what(:j,'insert into nowhere values(1);');
exec dbms_job.run(:j);
select broken||' '||failures from user_jobs;
exec dbms_job.broken(:j,true);
exec dbms_job.what(:j,null);
exec dbms_job.run(:j);
exec dbms_job.remove(:j);
commit;
drop table job_marks purge;
