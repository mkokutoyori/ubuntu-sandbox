set lines 150 pages 200 tab off
column consumer_group format a22
column value format a10
column mod format a20
column switch_group format a12
column grantee format a10
column granted_group format a20
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PZ', consumer_group1 => 'G1', group1_percent => 101)
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PZ', consumer_group1 => 'G1', consumer_group2 => 'G2', group2_percent => 101)
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PZ', consumer_group1 => 'G1', consumer_group2 => 'G2', consumer_group3 => 'G3', group3_percent => 101)
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PZ', consumer_group1 => 'G1', consumer_group2 => 'G2', consumer_group3 => 'G3', consumer_group4 => 'G4', group4_percent => 101)
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PZ', consumer_group1 => 'G1', consumer_group2 => 'G2', consumer_group3 => 'G3', consumer_group4 => 'G4', consumer_group5 => 'G5', group5_percent => 101)
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PZ', consumer_group1 => 'G1', consumer_group2 => 'G2', consumer_group3 => 'G3', consumer_group4 => 'G4', consumer_group5 => 'G5', consumer_group6 => 'G6', group6_percent => 101)
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PZ', consumer_group1 => 'G1', consumer_group2 => 'G2', consumer_group3 => 'G3', consumer_group4 => 'G4', consumer_group5 => 'G5', consumer_group6 => 'G6', consumer_group7 => 'G7', group7_percent => 101)
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PZ', consumer_group1 => 'G1', consumer_group2 => 'G2', consumer_group3 => 'G3', consumer_group4 => 'G4', consumer_group5 => 'G5', consumer_group6 => 'G6', consumer_group7 => 'G7', consumer_group8 => 'G8', group8_percent => 101)
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PZ', consumer_group1 => 'G1', group1_cpu => 101)
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PZ', consumer_group1 => 'G1', consumer_group2 => 'G2', group2_cpu => 101)
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PZ', consumer_group1 => 'G1', group1_percent => 5)
exec dbms_resource_manager.create_pending_area
exec dbms_resource_manager.create_plan_directive('PZ', 'LOW_GROUP', 'x', switch_group => 'G1')
exec dbms_resource_manager.create_plan_directive('PZ', 'DEFAULT_CONSUMER_GROUP', 'x', switch_time => 5)
select group_or_subplan, switch_group, switch_time from dba_rsrc_plan_directives where plan = 'PZ' and status = 'PENDING' order by 1;
exec dbms_resource_manager.update_plan_directive('PZ', 'G1', new_switch_group => 'LOW_GROUP')
exec dbms_resource_manager.update_plan_directive('PZ', 'G1', new_switch_time => 7)
exec dbms_resource_manager.update_plan_directive('PZ', 'G1', new_comment => 'c')
select group_or_subplan, switch_group, switch_time from dba_rsrc_plan_directives where plan = 'PZ' and status = 'PENDING' order by 1;
exec dbms_resource_manager.update_plan_directive('PZ', 'G1', new_switch_time => -1)
select group_or_subplan, switch_group, switch_time from dba_rsrc_plan_directives where plan = 'PZ' and status = 'PENDING' order by 1;
exec dbms_resource_manager.clear_pending_area
create user zcu identified by "Zcu_12345";
create role zrg;
exec dbms_resource_manager_privs.grant_switch_consumer_group('ZCU', 'G1', false)
exec dbms_resource_manager_privs.grant_switch_consumer_group('ZRG', 'G1', false)
exec dbms_resource_manager.set_initial_consumer_group('ZCU', 'G1')
exec dbms_resource_manager.set_initial_consumer_group('ZRG', 'G1')
exec dbms_resource_manager.set_initial_consumer_group('SYSTEM', 'LOW_GROUP')
select value, consumer_group from dba_rsrc_group_mappings where attribute = 'ORACLE_USER' order by 1;
select grantee, granted_group, initial_group from dba_rsrc_consumer_group_privs order by 1, 2;
exec dbms_resource_manager.set_initial_consumer_group('SYSTEM', 'SYS_GROUP')
select value, consumer_group from dba_rsrc_group_mappings where attribute = 'ORACLE_USER' order by 1;
exec dbms_resource_manager.create_pending_area
exec dbms_resource_manager.delete_plan_cascade('PZ')
exec dbms_resource_manager.submit_pending_area
exec dbms_resource_manager.clear_pending_area
drop user zcu;
drop role zrg;
select value, consumer_group from dba_rsrc_group_mappings where attribute = 'ORACLE_USER' order by 1;
select grantee, granted_group, initial_group from dba_rsrc_consumer_group_privs order by 1, 2;
exec dbms_resource_manager.create_pending_area
exec dbms_resource_manager.set_consumer_group_mapping('ORACLE_USER', 'ZCU', '')
exec dbms_resource_manager.delete_plan_cascade('PZ')
exec dbms_resource_manager.submit_pending_area
select consumer_group from dba_rsrc_consumer_groups where consumer_group like 'G_';
variable m varchar2(40)
variable a varchar2(40)
exec dbms_application_info.set_module('MODA', 'ACTB')
exec dbms_application_info.read_module(:m, :a)
print m a
exec dbms_application_info.read_module(action_name => :m, module_name => :a)
print m a
exec dbms_application_info.set_client_info('INFO')
exec dbms_application_info.read_client_info(:m)
print m
set serveroutput on
declare x varchar2(40); y varchar2(40); begin dbms_application_info.read_module(x, y); dbms_output.put_line(x || '/' || y); end;
/
declare x varchar2(3); y varchar2(40); begin dbms_application_info.read_module(x, y); end;
/
begin dbms_application_info.read_client_info('x'); end;
/
