set feedback on serveroutput on tab off
create user c##u86a identified by u86a;
grant create session, create table, create procedure to c##u86a;
create table c##u86a.t (n number);
create procedure c##u86a.p as n number; begin select count(*) into n from c##u86a.t; dbms_output.put_line('own '||n); end;
/
connect c##u86a/u86a
set serveroutput on
exec c##u86a.p
connect / as sysdba
drop user c##u86a cascade;
exit
