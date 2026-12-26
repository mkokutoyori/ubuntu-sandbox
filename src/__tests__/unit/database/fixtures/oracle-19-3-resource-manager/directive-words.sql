set lines 150 pages 200 tab off
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PZ', consumer_group1 => 'G1', group1_percent => 5)
exec dbms_resource_manager.create_pending_area
exec dbms_resource_manager.update_plan_directive('PZ', 'G1', new_pq_timeout_action => 'BAD')
exec dbms_resource_manager.update_plan_directive('PZ', 'G1', new_parallel_stmt_critical => 'BAD')
exec dbms_resource_manager.update_plan_directive('PZ', 'G1', new_pq_timeout_action => 'CANCEL')
exec dbms_resource_manager.update_plan_directive('PZ', 'G1', new_parallel_stmt_critical => 'BYPASS_QUEUE')
exec dbms_resource_manager.update_plan_directive('PZ', 'G1', new_parallel_stmt_critical => 'FALSE')
exec dbms_resource_manager.update_plan_directive('PZ', 'G1', new_parallel_stmt_critical => 'QUEUE')
exec dbms_resource_manager.update_plan_directive('PZ', 'G1', new_utilization_limit => 50)
exec dbms_resource_manager.update_plan_directive('PZ', 'G1', new_max_est_exec_time => 50, new_switch_estimate => true)
select utilization_limit, max_utilization_limit, parallel_stmt_critical, pq_timeout_action, switch_estimate, switch_for_call from dba_rsrc_plan_directives where plan = 'PZ' and group_or_subplan = 'G1' and status = 'PENDING';
exec dbms_resource_manager.delete_plan_cascade('PZ')
exec dbms_resource_manager.submit_pending_area
