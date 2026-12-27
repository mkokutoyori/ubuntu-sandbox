set lines 150 pages 0 tab off feedback off long 5000 serveroutput on
variable j number
variable k number
variable t varchar2(400)
variable i varchar2(400)
exec dbms_job.submit(:j,'null;',sysdate+1,'sysdate+1');
rollback;
select count(*) from user_jobs;
exec dbms_job.submit(:j,'null;',sysdate+1,'sysdate+1');
select log_user||' '||priv_user||' '||schema_user||' '||broken||' '||failures||' '||total_time||' '||instance||' '||interval||' '||what||' '||misc_env from user_jobs;
select nls_env from user_jobs;
select last_date||'|'||last_sec||'|'||this_date||'|'||this_sec, round(cast(next_date as date)-sysdate) from user_jobs;
select job_style||' '||job_type||' '||enabled||' '||state||' '||auto_drop||' '||schedule_type||' '||job_class||' '||job_creator||' '||job_priority from user_scheduler_jobs where job_name='DBMS_JOB$_'||:j;
select object_type||' '||status||' '||namespace||' '||generated||' '||oracle_maintained from user_objects where object_name='DBMS_JOB$_'||:j;
savepoint a;
exec dbms_job.submit(:k,'null;',sysdate+1);
select :k-:j from dual;
select count(*) from user_jobs;
rollback to a;
select count(*) from user_jobs;
exec dbms_job.change(:j,'begin null; end;',sysdate+3,'null');
select broken||' '||round(cast(next_date as date)-sysdate)||' ['||interval||'] '||what from user_jobs;
exec dbms_job.change(:j,null,null,null);
select broken||' '||round(cast(next_date as date)-sysdate)||' ['||interval||'] '||what from user_jobs;
exec dbms_job.interval(:j,'FREQ=DAILY');
exec dbms_job.next_date(:j,null);
exec dbms_job.what(:j,'zorg');
exec dbms_job.instance(:j,3,true);
select broken||' '||round(cast(next_date as date)-sysdate)||' ['||interval||'] '||what||' '||instance from user_jobs;
exec dbms_job.broken(:j,true);
select broken||' '||round(cast(next_date as date)-sysdate) from user_jobs;
select enabled||' '||state from user_scheduler_jobs where job_name='DBMS_JOB$_'||:j;
exec dbms_job.broken(:j,false,sysdate+2);
select broken||' '||round(cast(next_date as date)-sysdate) from user_jobs;
exec dbms_job.user_export(:j,:t,:i);
select substr(:t,1,instr(:t,'to_date')-1)||substr(:t,instr(:t,',interval')) from dual;
select :i from dual;
exec dbms_job.isubmit(4242,'null;',sysdate-3,'sysdate+1');
select round(cast(next_date as date)-sysdate) from user_jobs where job=4242;
exec dbms_job.remove(:j);
select job from user_jobs;
rollback;
select count(*) from user_jobs;
begin if dbms_job.is_jobq then dbms_output.put_line('q'); else dbms_output.put_line('pas q'); end if; end;
/
begin if dbms_job.background_process then dbms_output.put_line('b'); else dbms_output.put_line('pas b'); end if; end;
/
