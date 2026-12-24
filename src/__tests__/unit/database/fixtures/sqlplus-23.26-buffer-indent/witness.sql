set feedback off
select 1 a,
2 b
from dual;
list
select 1 a
from dual
where zzz = 1;
begin
null;
end;
/
list
save /tmp/w2save.sql replace
host cat /tmp/w2save.sql
exit
