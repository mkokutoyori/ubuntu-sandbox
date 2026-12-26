set lines 150 pages 200 tab off
column grantee format a10
column granted_group format a24
column initial_group format a14
column username format a10
column initial_rsrc_consumer_group format a24
column resource_consumer_group format a24
column mapped_consumer_group format a22
column mapping_attribute format a18
column attribute format a16
column value format a30
column consumer_group format a22
create user zcu identified by "Zcu_12345";
grant create session, select any dictionary to zcu;
exec dbms_resource_manager_privs.grant_system_privilege(grantee_name => 'ZCU', admin_option => false)
exec dbms_resource_manager.create_simple_plan(simple_plan => 'PSIMPLE', consumer_group1 => 'GA', group1_percent => 70, consumer_group2 => 'GB', group2_percent => 30)
alter system set resource_manager_plan = 'NOSUCH' scope = memory;
alter system set resource_manager_plan = 'NOSUCH';
exec dbms_resource_manager.switch_plan('PSIMPLE')
exec dbms_resource_manager_privs.grant_switch_consumer_group('ZCU', 'GA', false)
exec dbms_resource_manager_privs.grant_switch_consumer_group('ZCU', 'GB', false)
exec dbms_resource_manager_privs.grant_switch_consumer_group('ZCU', 'BATCH_GROUP', false)
exec dbms_resource_manager.set_initial_consumer_group('ZCU', 'GA')
select attribute, value, consumer_group from dba_rsrc_group_mappings where value = 'ZCU';
connect zcu/Zcu_12345
select resource_consumer_group from v$session where sid = sys_context('userenv', 'sid');
select mapping_attribute, mapped_consumer_group from v$rsrc_session_info where sid = sys_context('userenv', 'sid');
variable old varchar2(30)
exec dbms_session.switch_current_consumer_group('GB', :old, false)
print old
select resource_consumer_group from v$session where sid = sys_context('userenv', 'sid');
select mapping_attribute, mapped_consumer_group from v$rsrc_session_info where sid = sys_context('userenv', 'sid');
exec dbms_session.switch_current_consumer_group('BATCH_GROUP', :old, false)
print old
select resource_consumer_group from v$session where sid = sys_context('userenv', 'sid');
exec dbms_session.switch_current_consumer_group('SYS_GROUP', :old, true)
print old
select resource_consumer_group from v$session where sid = sys_context('userenv', 'sid');
exec dbms_resource_manager.switch_consumer_group_for_user('ZCU', 'GB')
select resource_consumer_group from v$session where sid = sys_context('userenv', 'sid');
exec dbms_resource_manager.switch_consumer_group_for_user('ZCU', 'SYS_GROUP')
exec dbms_resource_manager.switch_consumer_group_for_user('ZCU', 'NOSUCH')
exec dbms_resource_manager.switch_consumer_group_for_user('ZCU', 'OTHER_GROUPS')
exec dbms_resource_manager.switch_consumer_group_for_user('ZCU', 'GA')
select resource_consumer_group from v$session where sid = sys_context('userenv', 'sid');
exec for s in (select sid, serial# n from v$session where sid = sys_context('userenv', 'sid')) loop dbms_resource_manager.switch_consumer_group_for_sess(s.sid, s.n, 'GB'); end loop;
select resource_consumer_group from v$session where sid = sys_context('userenv', 'sid');
exec for s in (select sid, serial# n from v$session where sid = sys_context('userenv', 'sid')) loop dbms_resource_manager.switch_consumer_group_for_sess(s.sid, s.n, 'NOSUCH'); end loop;
exec for s in (select sid, serial# n from v$session where sid = sys_context('userenv', 'sid')) loop dbms_resource_manager.switch_consumer_group_for_sess(s.sid, s.n, 'LOW_GROUP'); end loop;
select resource_consumer_group from v$session where sid = sys_context('userenv', 'sid');
exec dbms_resource_manager.create_pending_area
exec dbms_resource_manager.set_consumer_group_mapping('ORACLE_USER', 'ZCU', 'GB')
exec dbms_resource_manager.submit_pending_area
connect zcu/Zcu_12345
select resource_consumer_group from v$session where sid = sys_context('userenv', 'sid');
select username, initial_rsrc_consumer_group from dba_users where username = 'ZCU';
select * from dba_rsrc_consumer_group_privs where grantee = 'ZCU' order by 2;
connect / as sysdba
exec dbms_resource_manager_privs.revoke_switch_consumer_group('ZCU', 'GB')
connect zcu/Zcu_12345
select resource_consumer_group from v$session where sid = sys_context('userenv', 'sid');
connect / as sysdba
exec dbms_resource_manager.create_pending_area
exec dbms_resource_manager.set_consumer_group_mapping('ORACLE_USER', 'ZCU', '')
exec dbms_resource_manager.submit_pending_area
select username, initial_rsrc_consumer_group from dba_users where username = 'ZCU';
connect zcu/Zcu_12345
select resource_consumer_group from v$session where sid = sys_context('userenv', 'sid');
connect / as sysdba
exec dbms_resource_manager.switch_plan('')
exec dbms_resource_manager.create_pending_area
exec dbms_resource_manager.delete_plan_cascade('PSIMPLE')
exec dbms_resource_manager.submit_pending_area
select username, initial_rsrc_consumer_group from dba_users where username = 'ZCU';
select * from dba_rsrc_consumer_group_privs order by 1, 2;
connect zcu/Zcu_12345
select resource_consumer_group from v$session where sid = sys_context('userenv', 'sid');
connect / as sysdba
drop user zcu cascade;
select * from dba_rsrc_consumer_group_privs order by 1, 2;
desc dba_rsrc_consumer_group_privs
desc user_rsrc_consumer_group_privs
desc user_rsrc_manager_system_privs
select * from user_rsrc_consumer_group_privs;
select * from user_rsrc_manager_system_privs;
