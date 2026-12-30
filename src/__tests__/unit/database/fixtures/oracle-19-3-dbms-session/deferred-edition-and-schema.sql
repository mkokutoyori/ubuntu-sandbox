set define off tab off serveroutput on
alter session set edition = nope;
alter session set edition = ora$base;
alter session set edition = "ORA$BASE";
exec dbms_session.set_edition_deferred('ora$base')
exec dbms_session.set_edition_deferred('"ora$base"')
exec dbms_session.set_edition_deferred(null)
exec dbms_session.set_current_schema_deferred('NOPE')
exec dbms_session.set_current_schema_deferred(null)
select sys_context('userenv','current_schema') from dual;
begin dbms_session.set_current_schema_deferred('SYSTEM'); dbms_output.put_line(sys_context('userenv','current_schema')); end;
/
select sys_context('userenv','current_schema') from dual;
alter session set current_schema = sys;
