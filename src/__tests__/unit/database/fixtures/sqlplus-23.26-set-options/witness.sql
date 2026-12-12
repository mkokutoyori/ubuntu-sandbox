set feedback off
select 1 a from dual;
select 2 b
from dual
/
select 3 c from dual

/
save /tmp/n59w create
@/tmp/n59w
start /tmp/n59w.sql
show escape
set escape ^
show escape
set escape '!'
show escape
set escape off
host rm -f /tmp/n59w*
exit
