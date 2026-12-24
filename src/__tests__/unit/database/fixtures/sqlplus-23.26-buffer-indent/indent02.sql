set feedback off
set trimout off
select 1 a from dual   
/
list
select 2 b from dual   ;
list
set trimout on
   select zzz from dual;
   select 1 a
   from dual
   where zzz = 1;
save /tmp/i2save.sql replace
host cat -A /tmp/i2save.sql
	select 3 c
	from dual
	where zzz = 1;
   select 1 a from dual
  ;
list
exit
