set feedback on serveroutput on tab off
create user c##w86a identified by w86a;
grant create session, create table, create procedure to c##w86a;
create user c##w86b identified by w86b;
grant create session to c##w86b;
create table c##w86a.t (n number);
create package c##w86a.pk as procedure pr; end;
/
create package body c##w86a.pk as procedure pr is n number; begin select count(*) into n from c##w86a.t; dbms_output.put_line('pkg '||n); end; end;
/
grant execute on c##w86a.pk to c##w86b;
connect c##w86b/w86b
set serveroutput on
exec c##w86a.pk.pr
exec c##w86a.pk.nosuch
connect / as sysdba
revoke execute on c##w86a.pk from c##w86b;
connect c##w86b/w86b
exec c##w86a.pk.pr
connect / as sysdba
drop user c##w86a cascade;
drop user c##w86b cascade;
exit
