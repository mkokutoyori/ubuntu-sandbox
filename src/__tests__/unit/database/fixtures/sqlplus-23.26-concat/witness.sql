set feedback off
define v = abc
select '&v.x' a, '&v..y' b from dual;
set verify off
select '&v.' c from dual;
exit
