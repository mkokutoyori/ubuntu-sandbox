set feedback off
set sqlterminator !
select 1 a from dual!
select 3 c from dual
!
select 4 d from dual
/
set sqlterminator off
select 6 f from dual

/
set sqlterminator on
select 7 g from dual;
set sqlterminator #
begin
  null;
end;
/
select 8 h from dual#
select 9 i from dual #
select 10 j
from dual #
set sqlterminator ;
exit
