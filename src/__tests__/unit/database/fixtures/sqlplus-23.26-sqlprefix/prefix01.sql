set feedback off
show sqlprefix
set sqlprefix ~
show sqlprefix
set sqlpre !
show sqlpre
set sqlpr #
set sqlprefix a
set sqlprefix ab
set sqlprefix
set sqlprefix off
set sqlprefix on
show sqlprefix
set sqlprefix #
prompt [1]
select 1 a
#prompt inside
from dual
/
prompt [2]
select 2 b
# show pagesize
from dual;
prompt [3]
select 3 c
#
from dual;
prompt [4]
select 4 d
#set pagesize 5
from dual connect by level <= 3;
set pagesize 14
prompt [5]
select 5 e
#list
from dual;
list
prompt [6]
begin
#prompt in block
  null;
end;
/
prompt [7]
#prompt at command level
prompt [8]
set sqlprefix ~
select 8 f
~prompt tilde
from dual;
set sqlprefix #
set sqlprompt 'SQL> '
exit
