set lines 150 pages 0 tab off feedback off long 5000 serveroutput on
variable j number
variable t varchar2(400)
exec dbms_job.remove(987654);
exec dbms_job.remove(null);
exec dbms_job.broken(987654,true);
exec dbms_job.what(987654,'null;');
exec dbms_job.interval(987654,'sysdate+1');
exec dbms_job.next_date(987654,sysdate);
exec dbms_job.change(987654,'null;',null,null);
exec dbms_job.change(987654,null,sysdate,null);
exec dbms_job.change(987654,null,null,'null');
exec dbms_job.instance(987654,1);
exec dbms_job.run(987654);
exec dbms_job.run(null);
exec dbms_job.user_export(987654,:t);
exec dbms_job.submit(:j,null);
exec dbms_job.submit(:j,'null;',sysdate+1,'zorg+1');
exec dbms_job.submit(:j,'null;',sysdate+1,'sysdate+1',false,3);
exec dbms_job.isubmit(null,'null;',sysdate+1);
exec dbms_job.isubmit(-4,'null;',sysdate+1);
exec dbms_job.isubmit(4243,null,sysdate+1);
exec dbms_job.isubmit(4243,'null;',sysdate+1,'sysdate+');
exec dbms_job.isubmit(4242,'null;',sysdate+1);
exec dbms_job.isubmit(4242,'null;',sysdate+1);
exec dbms_job.interval(4242,'zorg+1');
exec dbms_job.interval(4242,'');
exec dbms_job.what(4242,null);
rollback;
begin dbms_job.nope(1); end;
/
begin dbms_job.remove; end;
/
begin dbms_job.remove(1,2); end;
/
begin dbms_job.remove(nope=>1); end;
/
