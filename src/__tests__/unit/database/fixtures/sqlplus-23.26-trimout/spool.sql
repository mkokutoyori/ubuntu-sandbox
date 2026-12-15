connect system/oracle@localhost:1521/FREEPDB1
create or replace procedure p81 (a in number, b out varchar2, c in out date, d in number default 0) as begin b := 'x'; end;
/
spool /tmp/trim81spool1.lst
update dual set dummy = ;
list
desc p81
set linesize 30
select 'x' a, 1 n from dual;
set linesize 80
spool off
set trimspool on
spool /tmp/trim81spool2.lst
update dual set dummy = ;
list
desc p81
set linesize 30
select 'x' a, 1 n from dual;
set linesize 80
spool off
drop procedure p81;
host cat /tmp/trim81spool1.lst
host cat /tmp/trim81spool2.lst
exit
