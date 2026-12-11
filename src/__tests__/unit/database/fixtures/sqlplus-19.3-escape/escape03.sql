set escape \
select 'a\b' v from dual;
select 'a\\b' v from dual;
select 'a\&b' v from dual;
list
/
set serveroutput on
begin dbms_output.put_line('p\q\&r'); end;
/
set serveroutput off
set define off
select 'a\b' v from dual;
prompt x\y
set define on
set scan off
prompt x\y\&z
set scan on
set escape ^
set escape off
set escape on
show escape
set escape ^
set escape off
set escape ^
show escape
define v='m\n'
prompt &v
prompt \\
prompt \
prompt t\ u
-- c\&omment
rem r\&em
set escape off
prompt done
exit
