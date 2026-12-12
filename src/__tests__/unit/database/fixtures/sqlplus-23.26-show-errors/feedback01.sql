set tab off
prompt ## feedback on, errors
create or replace procedure p66 as begin x := 1; end;
/
prompt ## feedback on, ok
create or replace procedure p66 as begin null; end;
/
set feedback off
prompt ## feedback off, errors
create or replace procedure p66 as begin x := 1; end;
/
prompt ## feedback off, ok
create or replace procedure p66 as begin null; end;
/
prompt ## feedback off, view errors
create or replace force view v66 as select nosuch from dual;
prompt ## feedback off, alter compile errors
create or replace procedure p66 as begin x := 1; end;
/
alter procedure p66 compile;
prompt ## end
drop procedure p66;
drop view v66;
exit
