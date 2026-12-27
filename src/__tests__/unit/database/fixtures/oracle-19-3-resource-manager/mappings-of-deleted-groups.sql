set lines 150 pages 200 tab off
column value format a12
column consumer_group format a16
column username format a10
column initial_rsrc_consumer_group format a26
create user zcu identified by "Zcu_12345";
exec dbms_resource_manager.create_pending_area
exec dbms_resource_manager.create_consumer_group('G1', 'x')
exec dbms_resource_manager.set_consumer_group_mapping('ORACLE_USER', 'ZCU', 'G1')
exec dbms_resource_manager.set_consumer_group_mapping('CLIENT_ID', 'BOB', 'G1')
exec dbms_resource_manager.submit_pending_area
exec dbms_resource_manager.create_pending_area
exec dbms_resource_manager.delete_consumer_group('G1')
select value, consumer_group, status from dba_rsrc_group_mappings where value in ('ZCU', 'BOB') order by 3, 1;
exec dbms_resource_manager.submit_pending_area
exec dbms_resource_manager.set_consumer_group_mapping('CLIENT_ID', 'BOB', '')
exec dbms_resource_manager.submit_pending_area
select value, consumer_group, status from dba_rsrc_group_mappings where value in ('ZCU', 'BOB') order by 3, 1;
select username, initial_rsrc_consumer_group from dba_users where username = 'ZCU';
exec dbms_resource_manager.clear_pending_area
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PZ', consumer_group1 => 'G1', group1_percent => 5)
exec dbms_resource_manager_privs.grant_switch_consumer_group('ZCU', 'G1', false)
exec dbms_resource_manager.set_initial_consumer_group('ZCU', 'G1')
exec dbms_resource_manager.create_pending_area
exec dbms_resource_manager.delete_plan_cascade('PZ')
exec dbms_resource_manager.submit_pending_area
select value, consumer_group, status from dba_rsrc_group_mappings where value in ('ZCU', 'BOB') order by 3, 1;
select username, initial_rsrc_consumer_group from dba_users where username = 'ZCU';
exec dbms_resource_manager.create_pending_area
exec dbms_resource_manager.set_consumer_group_mapping('ORACLE_USER', 'ZCU', '')
exec dbms_resource_manager.submit_pending_area
drop user zcu;
