set lines 150 pages 200 tab off
column plan format a12
column group_or_subplan format a14
column grantee format a10
column granted_group format a24
column privilege format a30
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PS1', consumer_group1 => 'GA', group1_percent => 1)
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PS2', consumer_group1 => 'GA', group1_percent => 30)
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PS3', consumer_group1 => 'GA', group1_percent => 39)
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PS4', consumer_group1 => 'GA', group1_percent => 100, consumer_group2 => 'GB', group2_percent => 100, consumer_group3 => 'GC', group3_percent => 100, consumer_group4 => 'GD', group4_percent => 100, consumer_group5 => 'GE', group5_percent => 100, consumer_group6 => 'GF', group6_percent => 100)
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PS5', consumer_group1 => 'GA', group1_percent => 10, consumer_group2 => 'OTHER_GROUPS', group2_percent => 30)
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PS6', consumer_group1 => 'GA', group1_percent => 10, group1_cpu => 30)
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PS7', consumer_group1 => 'DEFAULT_PLAN', group1_percent => 10)
exec dbms_resource_manager.create_simple_plan('PS8', 'GA', 10, 'GB', 20)
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PZ', consumer_group1 => 'GA', group1_percent => -1)
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PZ', consumer_group1 => 'GA', consumer_group2 => 'GB', group2_percent => 101)
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PZ', consumer_group1 => 'GA', consumer_group2 => 'GB', consumer_group3 => 'GC', group3_percent => 101)
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PZ', consumer_group1 => 'GA', consumer_group2 => 'GB', consumer_group3 => 'GC', consumer_group4 => 'GD', group4_percent => 101)
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PZ', consumer_group1 => 'GA', consumer_group2 => 'GB', consumer_group4 => 'GD')
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PZ', consumer_group1 => 'GA', consumer_group3 => 'GB', consumer_group4 => 'GD')
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PS4', consumer_group1 => 'GA', group1_percent => 100, consumer_group2 => 'GB', group2_percent => 50, consumer_group3 => 'GC')
select plan, group_or_subplan, mgmt_p1 from dba_rsrc_plan_directives where plan like 'PS_' or plan = 'PZ' order by 1, 2;
exec dbms_resource_manager.create_pending_area
exec dbms_resource_manager.create_plan_directive('PS1', 'GB', 'x', mgmt_p1 => 101)
exec dbms_resource_manager.create_plan_directive('PS1', 'GB', 'x', mgmt_p3 => -5)
exec dbms_resource_manager.create_plan_directive('PS1', 'GB', 'x', max_idle_time => -5)
exec dbms_resource_manager.create_plan_directive('PS1', 'GB', 'x', switch_group => 'NOSUCH', switch_time => 5)
exec dbms_resource_manager.update_plan_directive('PS1', 'GA', new_mgmt_p1 => 101)
exec dbms_resource_manager.update_plan_directive('PS1', 'GA', new_cpu_p1 => 7)
exec dbms_resource_manager.update_plan_directive('PS1', 'GA', new_switch_group => 'NOSUCH', new_switch_time => 5)
exec dbms_resource_manager.update_plan_directive('PS1', 'GA', new_switch_group => 'LOW_GROUP', new_switch_time => 5, new_switch_for_call => true)
exec dbms_resource_manager.update_plan_directive('INTERNAL_PLAN', 'SYS_GROUP', new_mgmt_p1 => 5)
select mgmt_p1, switch_time, switch_for_call from dba_rsrc_plan_directives where plan = 'PS1' and group_or_subplan = 'GA' and status = 'PENDING';
exec dbms_resource_manager.clear_pending_area
create user zcu identified by "Zcu_12345";
create user zcv identified by "Zcv_12345";
create role zrg;
grant create session to zcu, zcv;
exec dbms_resource_manager_privs.grant_switch_consumer_group('ZCU', 'GA', true)
exec dbms_resource_manager_privs.grant_switch_consumer_group('ZRG', 'GB', false)
exec dbms_resource_manager_privs.grant_switch_consumer_group('ZCU', 'GA', false)
grant zrg to zcu;
exec dbms_resource_manager.switch_plan('PS4')
connect zcu/Zcu_12345
select * from user_rsrc_consumer_group_privs order by 1;
select * from user_rsrc_manager_system_privs;
exec dbms_resource_manager_privs.grant_switch_consumer_group('ZCV', 'GA', false)
exec dbms_resource_manager_privs.revoke_switch_consumer_group('ZCV', 'GA')
exec dbms_resource_manager_privs.revoke_switch_consumer_group('ZCU', 'GA')
exec dbms_resource_manager_privs.revoke_switch_consumer_group('ZRG', 'GB')
variable old varchar2(30)
exec dbms_session.switch_current_consumer_group('GB', :old, false)
exec dbms_session.switch_current_consumer_group('GC', :old, false)
exec dbms_session.switch_current_consumer_group('GD', :old, false)
exec dbms_session.switch_current_consumer_group('OTHER_GROUPS', :old, false)
exec dbms_session.switch_current_consumer_group('', :old, false)
exec dbms_session.switch_current_consumer_group('GD', :old, true)
print old
connect / as sysdba
select * from dba_rsrc_consumer_group_privs where granted_group like 'G_' order by 1, 2;
variable old varchar2(30)
exec dbms_session.switch_current_consumer_group('GD', :old, false)
exec dbms_resource_manager_privs.grant_switch_consumer_group('', 'GA', false)
exec dbms_resource_manager_privs.grant_system_privilege('ZCU', 'ADMINISTER_RESOURCE_MANAGER', false)
exec dbms_resource_manager_privs.grant_system_privilege('ZCU', 'administer resource manager', false)
select grantee, privilege, admin_option from dba_sys_privs where grantee = 'ZCU' order by 2;
exec dbms_resource_manager.switch_plan('')
drop user zcu cascade;
drop user zcv cascade;
drop role zrg;
select * from dba_rsrc_consumer_group_privs where granted_group like 'G_' order by 1, 2;
exec dbms_resource_manager.create_pending_area
begin for p in (select plan from dba_rsrc_plans where (plan like 'PS_' or plan = 'PZ') and status is null) loop dbms_resource_manager.delete_plan(p.plan); end loop; end;
/
begin for p in (select consumer_group g from dba_rsrc_consumer_groups where consumer_group like 'G_' and status is null) loop dbms_resource_manager.delete_consumer_group(p.g); end loop; end;
/
exec dbms_resource_manager.submit_pending_area
