set feedback off
set sqlprefix off
show sqlprefix
set termout off
select 1 a
#prompt after off
from dual;
set termout on
list
set sqlprefix on
show sqlprefix
set sqlprefix ~
set sqlprefix on
show sqlprefix
#zork
#select 2 b from dual;
#
# prompt spaced
set termout off
select 9 g
#zork
from dual;
set termout on
list
set sqlprefix ' '
select 3 c
#/
from dual;
exit
