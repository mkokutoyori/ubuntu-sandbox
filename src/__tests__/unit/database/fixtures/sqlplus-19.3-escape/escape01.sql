define h=HH
define b=BB
show escape
set escape \
show escape
prompt a\&b
prompt a\b
prompt a\\b
prompt a\\&b
prompt a\&&b
prompt end\
select 'x\&y' v from dual;
set escape off
show escape
prompt a\&b
set escape on
show escape
prompt c\&d
set escape ^
show escape
prompt e^&f
prompt e^^f
set escape ON
show escape
set esc #
show esc
prompt g#&h
set escape abc
show escape
set escape &
show escape
set escape '!'
show escape
set escape
show escape
set escape "~"
show escape
prompt i~&j
exit
