set feedback off linesize 200 pagesize 100 tab off
col sql_text format a70
begin
  null; -- i86f
end;
/
exec null /* i86g */
execute  null /* i86h */  ;
call dbms_application_info.set_action('i86i');
call dbms_application_info.set_action('i86i')
/
declare
  n number; -- i86j
begin
  select 1 into n from dual;
end;
/
select sql_id, hash_value, command_type, parse_calls, executions, length(sql_fulltext) len, sql_text from v$sql where sql_text like '%i86%' and sql_text not like '%v$sql%' order by sql_text;
exit
