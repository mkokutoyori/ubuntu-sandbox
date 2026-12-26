set define off tab off serveroutput on
create role zr1;
create role zr2 identified by "Zr2_pass1";
create role zr3;
grant zr3 to zr1;
create user zru identified by "Zru_pass1" quota unlimited on users;
grant create session, create procedure to zru;
grant zr1, zr2 to zru;
connect zru/Zru_pass1
set serveroutput on
create or replace procedure zshow authid current_user is begin
 for r in (select column_value n from table(sys.odcivarchar2list('ZR1','ZR2','ZR3','zr1','NOPE','PUBLIC'))) loop
  dbms_output.put_line(r.n||' '||case when dbms_session.is_role_enabled(r.n) then 'yes' else 'no' end||' '||case when dbms_session.current_is_role_enabled(r.n) then 'yes' else 'no' end||' '||case when dbms_session.session_is_role_enabled(r.n) then 'yes' else 'no' end);
 end loop; end;
/
create or replace procedure zdef is begin
 for r in (select column_value n from table(sys.odcivarchar2list('ZR1','ZR2','ZR3','PUBLIC'))) loop
  dbms_output.put_line(r.n||' '||case when dbms_session.is_role_enabled(r.n) then 'yes' else 'no' end||' '||case when dbms_session.current_is_role_enabled(r.n) then 'yes' else 'no' end||' '||case when dbms_session.session_is_role_enabled(r.n) then 'yes' else 'no' end);
 end loop; end;
/
show errors
exec zshow
exec zdef
set role none;
exec zshow
set role zr2 identified by "Zr2_pass1";
exec zshow
set role zr1;
exec zshow
exec dbms_session.set_role('all except zr2')
exec dbms_session.set_role('zr2')
exec dbms_session.set_role('nope')
exec zshow
exec if dbms_session.is_role_enabled('') then dbms_output.put_line('t'); end if;
exec if dbms_session.is_role_enabled('a b') then dbms_output.put_line('t'); else dbms_output.put_line('f'); end if;
exec if dbms_session.is_role_enabled('"ZR1"') then dbms_output.put_line('t'); else dbms_output.put_line('f'); end if;
exec if dbms_session.session_is_role_enabled('a b') then dbms_output.put_line('t'); else dbms_output.put_line('f'); end if;
exec if dbms_session.current_is_role_enabled('a b') then dbms_output.put_line('t'); else dbms_output.put_line('f'); end if;
connect / as sysdba
set serveroutput on
exec if dbms_session.is_role_enabled('DBA') then dbms_output.put_line('t'); else dbms_output.put_line('f'); end if;
exec if dbms_session.is_role_enabled('ZR2') then dbms_output.put_line('t'); else dbms_output.put_line('f'); end if;
drop user zru cascade;
drop role zr1;
drop role zr2;
drop role zr3;
