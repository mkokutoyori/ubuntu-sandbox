set feedback on serveroutput on tab off
create user c##v86a identified by v86a;
grant create session, create table, create procedure to c##v86a;
create user c##v86b identified by v86b;
grant create session to c##v86b;
create table c##v86a.t (n number);
create procedure c##v86a.p_def as n number; begin select count(*) into n from c##v86a.t; dbms_output.put_line('def '||n); end;
/
create procedure c##v86a.p_inv authid current_user as n number; begin select count(*) into n from c##v86a.t; dbms_output.put_line('inv '||n); end;
/
grant execute on c##v86a.p_def to c##v86b;
grant execute on c##v86a.p_inv to c##v86b;
connect c##v86b/v86b
set serveroutput on
exec c##v86a.p_def
begin
  c##v86a.p_def;
end;
/
exec c##v86a.p_inv
connect / as sysdba
revoke execute on c##v86a.p_def from c##v86b;
connect c##v86b/v86b
set serveroutput on
exec c##v86a.p_def
begin
  c##v86a.p_def;
end;
/
connect / as sysdba
drop user c##v86a cascade;
drop user c##v86b cascade;
exit
