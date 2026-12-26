set lines 150 pages 0 tab off
exec dbms_session.sleep(-1);
exec dbms_session.sleep(null);
exec dbms_session.sleep(3601);
exec dbms_session.sleep('a');
exec dbms_session.sleep;
exec dbms_session.sleep(1,2);
exec dbms_lock.sleep(-1);
exec dbms_lock.sleep(null);
exec dbms_lock.sleep(0);
exec dbms_session.sleep(0.01);
exec dbms_session.sleep(seconds=>0);
select dbms_session.sleep(1) from dual;
declare t timestamp := systimestamp; begin dbms_session.sleep(1.5); dbms_output.put_line('x'); end;
/
