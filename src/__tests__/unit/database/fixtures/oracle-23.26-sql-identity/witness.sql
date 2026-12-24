set feedback off
set tab off
alter system flush shared_pool;
select 'q83w' from dual;
select 'q83w' from dual;
select executions, parsing_schema_name from v$sql where sql_text = 'select ''q83w'' from dual';
exit
