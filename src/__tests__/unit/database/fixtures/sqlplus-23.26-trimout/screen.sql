connect system/oracle@localhost:1521/FREEPDB1
create or replace procedure p81 (a in number, b out varchar2, c in out date, d in number default 0) as begin b := 'x'; end;
/
create or replace package k81 as procedure pp (x in number default 1, y out number); end;
/
update dual set dummy = ;
list
select 1   
from dual   
where   ;
list
desc p81
desc k81
set trimout off
update dual set dummy = ;
list
desc p81
desc k81
drop package k81;
drop procedure p81;
exit
