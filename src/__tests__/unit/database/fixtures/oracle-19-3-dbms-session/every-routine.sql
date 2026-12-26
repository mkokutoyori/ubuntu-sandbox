set define off tab off serveroutput on pages 200 null ~
create user zru identified by "Zru_pass1" quota unlimited on users;
create role zr1;
create role zr2 identified by "Zr2_pass1";
grant create session, create procedure, create database link, alter session to zru;
grant zr1, zr2 to zru;
connect zru/Zru_pass1
set serveroutput on null ~
prompt ## set_role
exec dbms_session.set_role('none')
select role from session_roles;
exec dbms_session.set_role('zr2 identified by "Zr2_pass1"')
select role from session_roles;
exec dbms_session.set_role('zr2 identified by bad')
exec dbms_session.set_role('all')
exec dbms_session.set_role('zr1, ')
exec dbms_session.set_role(null)
exec dbms_session.set_role('')
create or replace procedure zd1 is begin dbms_session.set_role('zr1'); end;
/
exec zd1
create or replace procedure zd2 authid current_user is begin dbms_session.set_role('none'); end;
/
exec zd2
select role from session_roles;
exec set role none
begin execute immediate 'set role zr1'; end;
/
select role from session_roles;
prompt ## set_nls
exec dbms_session.set_nls('nls_date_format', '''YYYY-MM-DD''')
select date '2020-01-02' d from dual;
exec dbms_session.set_nls('nls_date_format', 'YYYY-MM-DD')
exec dbms_session.set_nls('nls_language', 'french')
exec dbms_session.set_nls('nls_language', 'american')
exec dbms_session.set_nls('nls_zorg', 'american')
exec dbms_session.set_nls('nls_language', 'zorg')
exec dbms_session.set_nls('open_cursors', '10')
exec dbms_session.set_nls('nls_date_format', '''DD-MON-RR''')
create or replace procedure zd3 is begin dbms_session.set_nls('nls_date_format', '''YYYY'''); end;
/
exec zd3
select date '2020-01-02' d from dual;
prompt ## close_database_link
exec dbms_session.close_database_link('nope')
create database link zl connect to zru identified by "Zru_pass1" using 'localhost:1521/ORCL';
exec dbms_session.close_database_link('zl')
prompt ## packages
create or replace package zp is n number := 0; procedure bump; end;
/
create or replace package body zp is procedure bump is begin n := n + 1; dbms_output.put_line('n='||n); end; end;
/
exec zp.bump
exec zp.bump
exec dbms_session.reset_package
exec zp.bump
set serveroutput on
exec zp.bump
exec zp.bump
exec dbms_session.modify_package_state(dbms_session.reinitialize)
exec zp.bump
exec zp.bump
exec dbms_session.modify_package_state(dbms_session.free_all_resources)
set serveroutput on
exec zp.bump
exec dbms_session.modify_package_state(7)
exec dbms_session.modify_package_state(null)
exec begin zp.bump; dbms_session.reset_package; zp.bump; end;
set serveroutput on
exec zp.bump
prompt ## alive
exec dbms_output.put_line(length(dbms_session.unique_session_id))
exec if dbms_session.is_session_alive(dbms_session.unique_session_id) then dbms_output.put_line('alive'); else dbms_output.put_line('dead'); end if;
exec if dbms_session.is_session_alive('00FF00010001') then dbms_output.put_line('alive'); else dbms_output.put_line('dead'); end if;
begin if dbms_session.is_session_alive('zorg') then dbms_output.put_line('alive'); end if; exception when others then dbms_output.put_line(sqlerrm); end;
/
begin if dbms_session.is_session_alive(null) then dbms_output.put_line('alive'); end if; exception when others then dbms_output.put_line(sqlerrm); end;
/
select case when dbms_session.unique_session_id = dbms_session.unique_session_id then 'same' end s from dual;
prompt ## misc
exec dbms_session.free_unused_user_memory
exec dbms_session.set_close_cached_open_cursors(true)
exec dbms_session.set_sql_trace(true)
exec dbms_session.set_sql_trace(false)
exec dbms_session.session_trace_enable
exec dbms_session.session_trace_enable(true, true, 'ZORG')
exec dbms_session.session_trace_disable
declare l dbms_session.appctxtabtyp; n number; begin dbms_session.list_context(l, n); dbms_output.put_line(n||' '||l.count); end;
/
exec dbms_session.zorg
exec dbms_session.set_role
exec dbms_session.use_default_edition_deferred
exec dbms_session.set_edition_deferred('NOPE')
exec dbms_session.set_current_schema_deferred('SYS')
connect / as sysdba
set serveroutput on
create or replace context zctx using sys.zsetc;
create or replace procedure zsetc is begin dbms_session.set_context('zctx','a1','v1'); dbms_session.set_context('zctx','a2','v2'); end;
/
exec zsetc
declare l dbms_session.appctxtabtyp; n number; begin dbms_session.list_context(l, n); dbms_output.put_line(n||' '||l.count); for i in 1..n loop dbms_output.put_line(l(i).namespace||'.'||l(i).attribute||'='||l(i).value); end loop; end;
/
select case when dbms_session.unique_session_id = to_char(sid,'FM000X')||to_char(serial#,'FM000X')||'0001' then 'same' end s from v$session where sid = sys_context('userenv','sid');
drop context zctx;
drop procedure zsetc;
drop user zru cascade;
drop role zr1;
drop role zr2;
