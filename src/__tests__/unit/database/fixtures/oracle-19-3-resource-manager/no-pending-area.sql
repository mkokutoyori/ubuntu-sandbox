exec dbms_resource_manager.validate_pending_area
exec dbms_resource_manager.submit_pending_area
exec dbms_application_info.set_module('MODULE', 'ACTION')
exec dbms_application_info.set_client_info('INFOS')
declare x varchar2(30); y varchar2(3); begin dbms_application_info.read_module(x, y); end;
/
declare x varchar2(3); begin dbms_application_info.read_client_info(x); end;
/
