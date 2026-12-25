create user zmv identified by "Zmv#2026x";
grant create session to zmv;
connect zmv/"Zmv#2026x"
exec dbms_resource_manager.create_pending_area
exec dbms_resource_manager.clear_pending_area
exec dbms_resource_manager.validate_pending_area
exec dbms_resource_manager.submit_pending_area
exec dbms_resource_manager.create_consumer_group('A','B')
exec dbms_resource_manager.delete_consumer_group('A')
exec dbms_resource_manager.create_plan('A','B')
exec dbms_resource_manager.delete_plan('A')
exec dbms_resource_manager.create_plan_directive('A','B','C')
exec dbms_resource_manager.delete_plan_directive('A','B')
exec dbms_resource_manager.set_consumer_group_mapping('ORACLE_USER','ZMV','A')
connect / as sysdba
drop user zmv;
