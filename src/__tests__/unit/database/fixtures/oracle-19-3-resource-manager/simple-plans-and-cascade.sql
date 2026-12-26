set lines 150 pages 200 tab off
column plan format a12
column group_or_subplan format a14
column comments format a20
column mgmt_method format a18
exec dbms_resource_manager.create_pending_area
exec dbms_resource_manager.submit_pending_area
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PS1', consumer_group1 => 'GA', group1_percent => 71)
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PS2', consumer_group1 => 'GA', group1_cpu => 60, consumer_group2 => 'GC', group2_cpu => 41)
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PS3', consumer_group1 => 'GA')
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PS4', consumer_group1 => 'GA', group1_percent => 10, consumer_group2 => 'GA', group2_percent => 20)
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PS5', consumer_group1 => 'LOW_GROUP', group1_percent => 10, consumer_group3 => 'GD', group3_percent => 5)
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PS6', consumer_group1 => 'SYS_GROUP', group1_percent => 10)
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PS7', consumer_group1 => 'GE', group1_percent => 10, consumer_group2 => 'GF')
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PS8', consumer_group1 => 'GE', group1_percent => 101)
exec dbms_resource_manager.create_simple_plan(simple_plan => null, consumer_group1 => 'GE', group1_percent => 101)
select plan, num_plan_directives n, mgmt_method, comments, mandatory, sub_plan from dba_rsrc_plans where plan like 'PS_' order by 1;
select plan, group_or_subplan, mgmt_p1, mgmt_p2, mgmt_p3, comments from dba_rsrc_plan_directives where plan like 'PS_' order by 1, 2;
select consumer_group, comments from dba_rsrc_consumer_groups where consumer_group like 'G_' order by 1;
exec dbms_resource_manager.create_pending_area
begin for p in (select plan from dba_rsrc_plans where plan like 'PS_' and status is null) loop dbms_resource_manager.delete_plan(p.plan); end loop; end;
/
begin for p in (select consumer_group g from dba_rsrc_consumer_groups where consumer_group like 'G_' and status is null) loop dbms_resource_manager.delete_consumer_group(p.g); end loop; end;
/
exec dbms_resource_manager.submit_pending_area
select plan from dba_rsrc_plans where plan like 'P%';
select consumer_group from dba_rsrc_consumer_groups where consumer_group like 'G%';
exec dbms_resource_manager.create_pending_area
exec dbms_resource_manager.create_plan('PTOP', 'haut')
exec dbms_resource_manager.create_plan('PSUB', 'bas')
exec dbms_resource_manager.create_plan('PAUTRE', 'autre')
exec dbms_resource_manager.create_consumer_group('GA', 'a')
exec dbms_resource_manager.create_consumer_group('GB', 'b')
exec dbms_resource_manager.create_plan_directive('PTOP', 'PSUB', 'd', mgmt_p1 => 60)
exec dbms_resource_manager.create_plan_directive('PTOP', 'OTHER_GROUPS', 'd', mgmt_p2 => 60)
exec dbms_resource_manager.create_plan_directive('PSUB', 'GA', 'd', mgmt_p1 => 60)
exec dbms_resource_manager.create_plan_directive('PSUB', 'OTHER_GROUPS', 'd', mgmt_p2 => 60)
exec dbms_resource_manager.create_plan_directive('PAUTRE', 'PSUB', 'd', mgmt_p1 => 60)
exec dbms_resource_manager.create_plan_directive('PAUTRE', 'GB', 'd', mgmt_p1 => 40)
exec dbms_resource_manager.create_plan_directive('PAUTRE', 'OTHER_GROUPS', 'd', mgmt_p2 => 60)
exec dbms_resource_manager.submit_pending_area
exec dbms_resource_manager.create_pending_area
exec dbms_resource_manager.delete_plan_cascade('PTOP')
exec dbms_resource_manager.delete_plan_cascade('PSUB')
exec dbms_resource_manager.delete_plan('PTOP')
exec dbms_resource_manager.delete_plan_cascade('PAUTRE')
exec dbms_resource_manager.submit_pending_area
select plan from dba_rsrc_plans where plan like 'P%';
select consumer_group from dba_rsrc_consumer_groups where consumer_group like 'G%';
exec dbms_resource_manager.switch_plan('INTERNAL_QUIESCE')
exec dbms_resource_manager.switch_plan('ORA$AUTOTASK_PLAN')
exec dbms_resource_manager.switch_plan('DEFAULT_PLAN', sid => 'ORCL')
show parameter resource_manager_plan
exec dbms_resource_manager.switch_plan('DEFAULT_PLAN', sid => 'BAD')
exec dbms_resource_manager.switch_plan('')
show parameter resource_manager_plan
exec dbms_resource_manager.switch_plan('SCHEDULER[0x1]:DEFAULT_PLAN')
exec dbms_resource_manager.switch_plan('FORCE:DEFAULT_PLAN')
show parameter resource_manager_plan
exec dbms_resource_manager.switch_plan('')
exec dbms_resource_manager.switch_consumer_group_for_user('SYSTEM', 'NOSUCH')
