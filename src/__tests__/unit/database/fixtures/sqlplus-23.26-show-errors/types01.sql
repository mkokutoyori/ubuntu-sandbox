set tab off
set feedback off
create or replace procedure p66 as begin x := 1; end;
/
create or replace function f66 return number as begin return y; end;
/
create or replace force view v66 as select nosuch from dual;
prompt ## the type must match
show errors function p66
show errors procedure f66
show errors function f66
show errors view v66
show errors procedure v66
prompt ## objects that do not exist
show errors trigger t66
show errors view nosuch66
show errors type ty66
show errors type body ty66
show errors package body k66
show errors dimension d66
show errors hierarchy h66
show errors analytic view av66
show errors attribute dimension ad66
prompt ## java goes through DBMS_JAVA
show errors java source j66
show errors java class j66
prompt ## bare after a view
show errors
drop procedure p66;
drop function f66;
drop view v66;
exit
