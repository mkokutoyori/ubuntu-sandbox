create user zmv identified by "Zmv#2026x";
grant create session to zmv;
connect zmv/"Zmv#2026x"
exec dbms_resource_manager.create_pending_area
exec dbms_resource_manager.clear_pending_area
exec dbms_resource_manager.validate_pending_area
exec dbms_resource_manager.submit_pending_area
exec dbms_resource_manager.create_consumer_group('A','B')
exec dbms_resource_manager.update_consumer_group('A','B')
exec dbms_resource_manager.delete_consumer_group('A')
exec dbms_resource_manager.create_plan('A','B')
exec dbms_resource_manager.update_plan('A','B')
exec dbms_resource_manager.delete_plan('A')
exec dbms_resource_manager.delete_plan_cascade('A')
exec dbms_resource_manager.create_simple_plan('A','B',10)
exec dbms_resource_manager.create_plan_directive('A','B','C')
exec dbms_resource_manager.update_plan_directive('A','B','C')
exec dbms_resource_manager.delete_plan_directive('A','B')
exec dbms_resource_manager.set_consumer_group_mapping('ORACLE_USER','ZMV','A')
exec dbms_resource_manager.set_consumer_group_mapping_pri(1,2,3,4,5,6,7,8)
exec dbms_resource_manager.set_initial_consumer_group('ZMV','A')
exec dbms_resource_manager.switch_consumer_group_for_sess(1,1,'A')
exec dbms_resource_manager.switch_consumer_group_for_user('ZMV','A')
exec dbms_resource_manager.switch_plan('A')
exec dbms_resource_manager.calibrate_io(1,1)
exec dbms_resource_manager_privs.grant_switch_consumer_group('ZMV','A',false)
exec dbms_resource_manager_privs.revoke_switch_consumer_group('ZMV','A')
exec dbms_resource_manager_privs.grant_system_privilege('ZMV')
exec dbms_resource_manager_privs.revoke_system_privilege('ZMV')
connect / as sysdba
drop user zmv;
