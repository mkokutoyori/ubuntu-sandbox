set lines 160 serveroutput on
create table zc (a number);
declare type t is table of number; x t := t(1,2); begin forall i in 1..2 insert into zc values (i); end;
/
declare type t is table of number; x t := t(1,2); begin forall i in 1..2 insert into zc values (x(i)); dbms_output.put_line(sql%rowcount); end;
/
begin raise_application_error(-20001, rpad('m',3000,'n')); end;
/
begin raise_application_error(-20001, rpad('m',2048,'n')); end;
/
begin raise_application_error(-19999, 'x'); end;
/
begin raise_application_error(-20001, null); end;
/
begin dbms_scheduler.create_job(job_name=>'ZJ1', job_type=>'PLSQL_BLOCK', job_action=>'begin insert into zc values (4); end', enabled=>false); end;
/
exec dbms_scheduler.run_job('ZJ1')
select count(*) from zc where a=4;
exec dbms_scheduler.drop_job('ZJ1')
drop table zc purge;
