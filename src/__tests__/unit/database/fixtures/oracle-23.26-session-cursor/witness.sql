set feedback off linesize 200 pagesize 100 tab off
select 'k86w' tag from dual;
select 'k86w' tag from dual;
col sql_text format a40
select status from v$session where sid = sys_context('userenv','sid');
select executions, sql_text from v$sql where sql_text like 'select ''k86w''%';
exit
