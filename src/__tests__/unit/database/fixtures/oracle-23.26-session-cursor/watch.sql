set feedback off linesize 200 pagesize 100 tab off
col sql_id format a13
col prev_sql_id format a13
select sql_id, sql_hash_value, sql_child_number sc, nvl2(sql_exec_start,'Y','N') ss, sql_exec_id, prev_sql_id, prev_hash_value, prev_child_number pc, nvl2(prev_exec_start,'Y','N') ps, prev_exec_id, status from v$session where client_info = 'm86A';
exit
