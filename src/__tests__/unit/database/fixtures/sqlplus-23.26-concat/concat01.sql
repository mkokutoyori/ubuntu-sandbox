set feedback off
define v = abc
select '&v.x' a from dual;
show concat
set concat +
show concat
select '&v+x' a, '&v.x' b from dual;
set concat off
show concat
select '&v.x' a from dual;
set concat on
show concat
set concat a
set concat ab
set concat
set conc !
show conc
set con #
show con
set concat ' '
show concat
set concat .
select '&v..y' a from dual;
exit
