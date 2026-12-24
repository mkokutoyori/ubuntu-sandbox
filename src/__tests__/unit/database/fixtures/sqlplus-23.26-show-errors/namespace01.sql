set feedback off
set tab off
create user c##u66 identified by u66 quota unlimited on users;
grant create session, create table, create procedure, create trigger, create view to c##u66;
connect c##u66/u66
set feedback off
set tab off
create table t66tab (a number);
create or replace trigger t66 before insert on t66tab for each row begin :new.zz := 1; end;
/
create or replace procedure p66 as begin x := 1; end;
/
create or replace procedure t66 as begin w := 1; end;
/
prompt ## a trigger and a procedure share a name
show errors trigger t66
show errors procedure t66
show errors
column name format a10
column type format a12
column text format a50
select name, type, line, position, text from user_errors order by name, type, sequence;
drop procedure p66;
drop trigger t66;
prompt ## dropping an object drops its errors
select name, type, line, position, text from user_errors order by name, type, sequence;
show errors procedure p66
show errors trigger t66
show errors
show errors procedure c##u66.t66
show errors procedure sys.t66
connect / as sysdba
drop user c##u66 cascade;
prompt ## dropping the user drops its errors
select count(*) from dba_errors where owner = 'C##U66';
exit
