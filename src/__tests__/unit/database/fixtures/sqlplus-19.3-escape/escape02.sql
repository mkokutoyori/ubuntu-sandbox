define b=BB
set escape \
set define #
prompt a\#b
prompt a\&b
set define on
show define
show escape
set define off
show escape
prompt a\&b
set define on
set escape off
set define \
show define
set escape \
show escape
show define
set define &
set escape on
ttitle left 'T\&b'
select 1 from dual;
ttitle off
set escape \
define x=a\&b
define x
column v new_value nv
select 'q' v from dual;
prompt [\&nv]
exit
