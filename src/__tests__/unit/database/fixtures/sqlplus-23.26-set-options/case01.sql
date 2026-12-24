set feedback off serveroutput on
set sqlcase upper
select 'abc' "Mixed", 'Def' lower_alias from dual;
list
begin dbms_output.put_line('pl/sql text'); end;
/
set sqlcase lower
select 'ABC' "MiXed", DUMMY from DUAL;
set sqlcase mixed
select 'AbC' x from dual;
set sqlcase upper
prompt this prompt stays as typed
define v = 'aBc'
select '&v' y from dual;
exit
