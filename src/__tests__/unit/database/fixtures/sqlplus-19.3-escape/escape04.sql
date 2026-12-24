set escape \
define v='m\n'
define v
prompt &v
prompt \\
prompt t\ u
define w=W
set verify on
select '&w\&w' v
from dual
where '\&w' = '\&w';
list
set verify off
select 'z' v from dual where 'a\&' = 'a&';
select 'k\
l' v from dual;
set escape off
prompt done
exit
