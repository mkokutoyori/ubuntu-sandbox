set tab off
set feedback off
create or replace procedure p66 as begin x := 1; end;
/
create or replace view v66 as select * from dual;
prompt ## a valid view is the last object created
show errors
create or replace procedure p66 as begin x := 1; end;
/
create table t66tab (a number);
select 1 from dual;
prompt ## a table or a query is not
show errors
create or replace view v66 as select nosuch from dual;
prompt ## a CREATE OR REPLACE VIEW that fails keeps the view and is not
show errors
desc v66
drop procedure p66;
drop view v66;
drop table t66tab purge;
exit
