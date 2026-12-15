set feedback off linesize 200 pagesize 100 tab off
col sql_id format a13
col prev_sql_id format a13
select 'h86b' tag from dual;
select sql_id, sql_hash_value, sql_child_number sc, nvl2(sql_exec_start,'Y','N') ss, sql_exec_id, prev_sql_id, prev_hash_value, prev_child_number pc, nvl2(prev_exec_start,'Y','N') ps, prev_exec_id, status from v$session where sid = sys_context('userenv','sid') /* h86 */;
/
begin
  null; -- h86c
end;
/
select sql_id, sql_hash_value, sql_child_number sc, nvl2(sql_exec_start,'Y','N') ss, sql_exec_id, prev_sql_id, prev_hash_value, prev_child_number pc, nvl2(prev_exec_start,'Y','N') ps, prev_exec_id, status from v$session where sid = sys_context('userenv','sid') /* h86 */;
exec null /* h86d */
select sql_id, sql_hash_value, sql_child_number sc, nvl2(sql_exec_start,'Y','N') ss, sql_exec_id, prev_sql_id, prev_hash_value, prev_child_number pc, nvl2(prev_exec_start,'Y','N') ps, prev_exec_id, status from v$session where sid = sys_context('userenv','sid') /* h86 */;
call dbms_application_info.set_action('h86e');
select sql_id, sql_hash_value, sql_child_number sc, nvl2(sql_exec_start,'Y','N') ss, sql_exec_id, prev_sql_id, prev_hash_value, prev_child_number pc, nvl2(prev_exec_start,'Y','N') ps, prev_exec_id, status from v$session where sid = sys_context('userenv','sid') /* h86 */;
exit
