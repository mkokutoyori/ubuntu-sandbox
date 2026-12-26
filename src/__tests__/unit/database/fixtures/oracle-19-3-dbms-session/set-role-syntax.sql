set define off tab off serveroutput on
set role ;
set role zr1, ;
set role 'x';
set role 1;
set role none none;
set role all except;
set role zr1 identified;
begin set zz; end;
/
begin
  null; set transaction read only; commit; end;
/
begin set role dba; end;
/
begin set constraints all immediate; end;
/
select count(*) from session_roles;
set role dba;
select count(*) from session_roles;
set role none;
select count(*) from session_roles;
set role all;
select count(*) from session_roles;
exec dbms_output.put_line(sys_context('SYS_SESSION_ROLES','DBA'))
