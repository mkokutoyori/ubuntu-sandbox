set define off tab off serveroutput on pages 200 null ~
create role zr1;
create user zru identified by "Zru_pass1" quota unlimited on users;
grant create session, create procedure, alter session, select_catalog_role to zru;
grant zr1 to zru;
connect zru/Zru_pass1
set serveroutput on null ~
create or replace procedure zt1 is begin execute immediate 'set role zr1'; end;
/
exec zt1
column sql_trace_waits format a10
column sql_trace_binds format a10
select sql_trace, sql_trace_waits, sql_trace_binds, sql_trace_plan_stats from v$session where sid = sys_context('userenv','sid');
exec dbms_session.set_sql_trace(true)
select sql_trace, sql_trace_waits, sql_trace_binds, sql_trace_plan_stats from v$session where sid = sys_context('userenv','sid');
exec dbms_session.session_trace_enable
select sql_trace, sql_trace_waits, sql_trace_binds, sql_trace_plan_stats from v$session where sid = sys_context('userenv','sid');
exec dbms_session.session_trace_enable(false, true, 'ALL_EXECUTIONS')
select sql_trace, sql_trace_waits, sql_trace_binds, sql_trace_plan_stats from v$session where sid = sys_context('userenv','sid');
exec dbms_session.session_trace_enable(plan_stat => 'never')
select sql_trace, sql_trace_waits, sql_trace_binds, sql_trace_plan_stats from v$session where sid = sys_context('userenv','sid');
exec dbms_session.session_trace_disable
select sql_trace, sql_trace_waits, sql_trace_binds, sql_trace_plan_stats from v$session where sid = sys_context('userenv','sid');
alter session set sql_trace = true;
select sql_trace, sql_trace_waits, sql_trace_binds, sql_trace_plan_stats from v$session where sid = sys_context('userenv','sid');
alter session set sql_trace = false;
select sql_trace, sql_trace_waits, sql_trace_binds, sql_trace_plan_stats from v$session where sid = sys_context('userenv','sid');
alter session set events '10046 trace name context forever, level 12';
select sql_trace, sql_trace_waits, sql_trace_binds, sql_trace_plan_stats from v$session where sid = sys_context('userenv','sid');
alter session set events '10046 trace name context off';
select sql_trace, sql_trace_waits, sql_trace_binds, sql_trace_plan_stats from v$session where sid = sys_context('userenv','sid');
exec dbms_session.set_sql_trace(null)
connect / as sysdba
revoke alter session from zru;
connect zru/Zru_pass1
set serveroutput on null ~
exec dbms_session.set_sql_trace(true)
exec dbms_session.session_trace_enable
exec dbms_session.session_trace_disable
select sql_trace from v$session where sid = sys_context('userenv','sid');
exec dbms_output.put_line('a'); dbms_session.modify_package_state(2); dbms_output.put_line('b')
exec dbms_output.put_line('c')
set serveroutput on
exec dbms_output.put_line('a'); dbms_session.reset_package; dbms_output.put_line('b')
exec dbms_output.put_line('c')
connect / as sysdba
drop user zru cascade;
drop role zr1;
