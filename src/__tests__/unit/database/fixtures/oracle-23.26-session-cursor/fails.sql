set feedback off linesize 200 pagesize 100 tab off
col sql_text format a60
select * from nosuch_j86;
select 1/0 j86 from dual;
select j86x from dual;
begin
  nul; -- j86
end;
/
exec raise_application_error(-20086, 'j86')
select sql_id, command_type, parse_calls, executions, sql_text from v$sql where sql_text like '%j86%' and sql_text not like '%v$sql%' order by sql_text;
exit
