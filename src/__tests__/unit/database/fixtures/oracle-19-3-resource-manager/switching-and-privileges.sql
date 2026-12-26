set lines 150 pages 200 tab off
column grantee format a10
column granted_group format a24
column initial_group format a14
column username format a10
column initial_rsrc_consumer_group format a24
column resource_consumer_group format a24
column value format a40
create user zcu identified by "Zcu_12345";
create user zcv identified by "Zcv_12345";
grant create session to zcu, zcv;
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PSIMPLE', consumer_group1 => 'GA', group1_percent => 70, consumer_group2 => 'GB', group2_percent => 30)
exec dbms_resource_manager_privs.grant_switch_consumer_group('ZCU', 'GA', false)
exec dbms_resource_manager_privs.grant_switch_consumer_group('ZCU', 'NOSUCH', false)
exec dbms_resource_manager_privs.grant_switch_consumer_group('NOBODY', 'GA', false)
exec dbms_resource_manager_privs.grant_switch_consumer_group('ZCU', 'OTHER_GROUPS', false)
exec dbms_resource_manager_privs.grant_switch_consumer_group('ZCU', 'GB', true)
select * from dba_rsrc_consumer_group_privs where grantee = 'ZCU' order by 2;
exec dbms_resource_manager.set_initial_consumer_group('ZCU', 'GA')
exec dbms_resource_manager.set_initial_consumer_group('ZCV', 'GA')
exec dbms_resource_manager.set_initial_consumer_group('ZCU', 'NOSUCH')
exec dbms_resource_manager.set_initial_consumer_group('NOBODY', 'GA')
select username, initial_rsrc_consumer_group from dba_users where username in ('ZCU', 'ZCV') order by 1;
select * from dba_rsrc_consumer_group_privs where grantee = 'ZCU' order by 2;
exec dbms_resource_manager.switch_plan('PSIMPLE')
select value from v$parameter where name = 'resource_manager_plan';
exec dbms_resource_manager.switch_plan('NOSUCH')
exec dbms_resource_manager.switch_plan('PSIMPLE', allow_scheduler_plan_switches => false)
select value from v$parameter where name = 'resource_manager_plan';
exec dbms_resource_manager.switch_consumer_group_for_user('NOBODY', 'GA')
exec dbms_resource_manager.switch_consumer_group_for_user('ZCV', 'NOSUCH')
exec dbms_resource_manager.switch_consumer_group_for_user('ZCV', 'GB')
exec dbms_resource_manager.switch_consumer_group_for_sess(9999, 1, 'GB')
connect zcu/Zcu_12345
variable old varchar2(30)
exec dbms_session.switch_current_consumer_group('GB', :old, false)
print old
exec dbms_session.switch_current_consumer_group('SYS_GROUP', :old, false)
exec dbms_session.switch_current_consumer_group('NOSUCH', :old, false)
exec dbms_session.switch_current_consumer_group('NOSUCH', :old, true)
exec dbms_resource_manager_privs.grant_switch_consumer_group('ZCV', 'GB', false)
exec dbms_resource_manager_privs.grant_switch_consumer_group('ZCV', 'GA', false)
connect / as sysdba
select * from dba_rsrc_consumer_group_privs where grantee in ('ZCU', 'ZCV') order by 1, 2;
exec dbms_resource_manager_privs.revoke_switch_consumer_group('ZCU', 'GA')
exec dbms_resource_manager_privs.revoke_switch_consumer_group('ZCU', 'GA')
exec dbms_resource_manager_privs.revoke_switch_consumer_group('ZCU', 'NOSUCH')
exec dbms_resource_manager_privs.revoke_switch_consumer_group('NOBODY', 'GB')
select * from dba_rsrc_consumer_group_privs where grantee in ('ZCU', 'ZCV') order by 1, 2;
select username, initial_rsrc_consumer_group from dba_users where username in ('ZCU', 'ZCV') order by 1;
column privilege format a30
exec dbms_resource_manager_privs.grant_system_privilege(grantee_name => 'ZCU', admin_option => false)
exec dbms_resource_manager_privs.grant_system_privilege(grantee_name => 'ZCV', admin_option => true)
exec dbms_resource_manager_privs.grant_system_privilege(grantee_name => 'NOBODY', admin_option => true)
exec dbms_resource_manager_privs.grant_system_privilege(grantee_name => 'ZCV', privilege_name => 'CREATE SESSION', admin_option => true)
select * from dba_rsrc_manager_system_privs where grantee in ('ZCU', 'ZCV') order by 1;
select grantee, privilege, admin_option from dba_sys_privs where grantee in ('ZCU', 'ZCV') order by 1, 2;
connect zcu/Zcu_12345
exec dbms_resource_manager.create_pending_area
exec dbms_resource_manager.clear_pending_area
exec dbms_resource_manager_privs.grant_system_privilege(grantee_name => 'ZCV', admin_option => false)
connect / as sysdba
exec dbms_resource_manager_privs.revoke_system_privilege('ZCU')
exec dbms_resource_manager_privs.revoke_system_privilege('ZCU')
exec dbms_resource_manager_privs.revoke_system_privilege('NOBODY')
exec dbms_resource_manager.switch_plan('')
select value from v$parameter where name = 'resource_manager_plan';
drop user zcu cascade;
drop user zcv cascade;
exec dbms_resource_manager.create_pending_area
exec dbms_resource_manager.delete_plan_cascade('PSIMPLE')
exec dbms_resource_manager.submit_pending_area
