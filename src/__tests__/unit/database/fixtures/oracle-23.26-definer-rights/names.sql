set feedback on serveroutput on tab off
create user c##x86a identified by x86a;
grant create session, create procedure to c##x86a;
create procedure c##x86a.p as begin null; end;
/
exec c##x86a.nosuch
exec nosuch_x86.pr
exec nosuch_x86.pk.pr
exec nosuch_x86
drop user c##x86a cascade;
exit
