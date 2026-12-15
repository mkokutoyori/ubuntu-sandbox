set feedback off
set tab off
set linesize 120
set pagesize 100
alter system flush shared_pool;
select 'q83a' from dual;
select 'q83b' from dual ;
select 'q83c'
  from dual;
SELECT 'q83d' FROM DUAL;
   select 'q83e' from dual;
select	'q83i'	from dual;
column sql_text format a40
select sql_id, hash_value, '[' || sql_text || ']' sql_text, length(sql_text) len, instr(sql_text, chr(10)) nl, instr(sql_fulltext, chr(10)) fnl, instr(sql_fulltext, chr(9)) ftab from v$sql where sql_text like '%q83%' and sql_text not like '%v$sql%' order by sql_text;
select sql_id, hash_value, executions, version_count from v$sqlarea where sql_text like '%q83%' and sql_text not like '%v$sql%' order by sql_text;
exit
