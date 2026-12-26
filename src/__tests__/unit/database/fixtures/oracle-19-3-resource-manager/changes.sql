set lines 150 pages 200 tab off
column plan format a12
column consumer_group format a14
column group_or_subplan format a14
column status format a8
column comments format a20
column mgmt_method format a18
column category format a14
exec dbms_resource_manager.update_plan('PJOUR', new_comment => 'x')
exec dbms_resource_manager.update_consumer_group('CAISSE', new_comment => 'x')
exec dbms_resource_manager.update_plan_directive('PJOUR', 'CAISSE', new_mgmt_p1 => 10)
exec dbms_resource_manager.delete_plan_cascade('PJOUR')
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PSIMPLE', consumer_group1 => 'GA', group1_percent => 70, consumer_group2 => 'GB', group2_percent => 30)
select plan, num_plan_directives n, mgmt_method, comments, status from dba_rsrc_plans where plan = 'PSIMPLE';
select plan, group_or_subplan, type, mgmt_p1, mgmt_p2, mgmt_p3, comments from dba_rsrc_plan_directives where plan = 'PSIMPLE' order by 2;
select consumer_group, mgmt_method, category, comments from dba_rsrc_consumer_groups where consumer_group in ('GA','GB');
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PSIMPLE', consumer_group1 => 'GA', group1_percent => 70)
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PSIMPLE2', consumer_group1 => 'GA', group1_percent => 70, consumer_group2 => 'GB', group2_percent => 50)
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PSIMPLE3', consumer_group1 => 'GA', group1_cpu => 60, consumer_group2 => 'GC', group2_cpu => 40)
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PSIMPLE4')
select plan, num_plan_directives n from dba_rsrc_plans where plan like 'PSIMPLE%' order by 1;
select plan, group_or_subplan, mgmt_p1, mgmt_p2, mgmt_p3 from dba_rsrc_plan_directives where plan like 'PSIMPLE_' order by 1, 2;
exec dbms_resource_manager.create_pending_area
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PSIMPLE5', consumer_group1 => 'GA', group1_percent => 70)
exec dbms_resource_manager.create_pending_area
exec dbms_resource_manager.create_plan('PJOUR', 'Plan de jour')
exec dbms_resource_manager.create_consumer_group('CAISSE', 'Groupe caisse')
exec dbms_resource_manager.create_plan_directive('PJOUR', 'CAISSE', 'Directive', mgmt_p1 => 60, switch_group => 'LOW_GROUP', switch_time => 10)
exec dbms_resource_manager.create_plan_directive('PJOUR', 'OTHER_GROUPS', 'Le reste', mgmt_p1 => 40)
exec dbms_resource_manager.update_plan('PJOUR', new_comment => 'Nouveau', new_mgmt_mth => 'RATIO')
exec dbms_resource_manager.update_plan('NOSUCH', new_comment => 'Nouveau')
exec dbms_resource_manager.update_plan('PJOUR', new_mgmt_mth => 'BOGUS')
exec dbms_resource_manager.update_plan('DEFAULT_PLAN', new_comment => 'Nouveau')
exec dbms_resource_manager.update_plan('PJOUR', new_mgmt_mth => 'EMPHASIS')
exec dbms_resource_manager.update_consumer_group('CAISSE', new_comment => 'Neuf', new_mgmt_mth => 'RUN-TO-COMPLETION', new_category => 'BATCH')
exec dbms_resource_manager.update_consumer_group('NOSUCH', new_comment => 'Neuf')
exec dbms_resource_manager.update_consumer_group('CAISSE', new_mgmt_mth => 'BOGUS')
exec dbms_resource_manager.update_consumer_group('CAISSE', new_category => 'BOGUS')
exec dbms_resource_manager.update_consumer_group('SYS_GROUP', new_comment => 'Neuf')
exec dbms_resource_manager.update_plan_directive('PJOUR', 'CAISSE', new_comment => 'Changee', new_mgmt_p1 => 50, new_max_idle_time => 300)
exec dbms_resource_manager.update_plan_directive('PJOUR', 'CAISSE', new_switch_time => -1, new_switch_group => '')
exec dbms_resource_manager.update_plan_directive('PJOUR', 'LOW_GROUP', new_mgmt_p1 => 50)
exec dbms_resource_manager.update_plan_directive('NOSUCH', 'LOW_GROUP', new_mgmt_p1 => 50)
exec dbms_resource_manager.update_plan_directive('PJOUR', 'NOSUCH', new_mgmt_p1 => 50)
exec dbms_resource_manager.submit_pending_area
select plan, num_plan_directives n, mgmt_method, comments, status from dba_rsrc_plans where plan = 'PJOUR';
select plan, group_or_subplan, mgmt_p1, switch_group, switch_time, max_idle_time, comments, status from dba_rsrc_plan_directives where plan = 'PJOUR' order by 2;
select consumer_group, mgmt_method, category, comments from dba_rsrc_consumer_groups where consumer_group = 'CAISSE';
exec dbms_resource_manager.create_pending_area
exec dbms_resource_manager.delete_plan_cascade('NOSUCH')
exec dbms_resource_manager.delete_plan_cascade('DEFAULT_PLAN')
exec dbms_resource_manager.delete_plan_cascade('PJOUR')
exec dbms_resource_manager.delete_plan_cascade('PSIMPLE')
exec dbms_resource_manager.delete_plan_cascade('PSIMPLE3')
exec dbms_resource_manager.submit_pending_area
select plan from dba_rsrc_plans where plan like 'P%' order by 1;
select consumer_group from dba_rsrc_consumer_groups where consumer_group in ('CAISSE', 'GA', 'GB', 'GC', 'LOW_GROUP') order by 1;
exec dbms_resource_manager.create_pending_area
exec dbms_resource_manager.delete_plan('PSIMPLE4')
exec dbms_resource_manager.submit_pending_area
select plan from dba_rsrc_plans where plan like 'P%' order by 1;
exec dbms_resource_manager.create_pending_area
begin for p in (select plan from dba_rsrc_plans where plan like 'PSIMPLE%' and status is null) loop dbms_resource_manager.delete_plan(p.plan); end loop; end;
/
begin for p in (select consumer_group g from dba_rsrc_consumer_groups where consumer_group like 'G_' and status is null) loop dbms_resource_manager.delete_consumer_group(p.g); end loop; end;
/
exec dbms_resource_manager.submit_pending_area
