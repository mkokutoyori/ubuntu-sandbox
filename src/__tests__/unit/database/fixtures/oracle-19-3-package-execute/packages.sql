create user zmv identified by "Zmv#2026x";
create user zdb identified by "Zmv#2026x";
create user zown identified by "Zmv#2026x";
grant create session, create procedure to zmv;
grant dba to zdb;
grant create session, create procedure to zown;
grant execute on dbms_lock to zown;
grant execute on dbms_rls to zown;
connect zmv/"Zmv#2026x"
exec dbms_lock.sleep(0)
exec dbms_session.sleep(0)
exec dbms_monitor.session_trace_disable
exec dbms_rls.drop_policy('ZOWN','T','P')
exec dbms_fga.drop_policy('ZOWN','T','P')
exec dbms_redact.drop_policy('ZOWN','T','P')
exec dbms_workload_repository.create_snapshot
exec dbms_network_acl_admin.drop_acl('x')
exec dbms_service.start_service('x')
exec dbms_system.ksdwrt(2,'x')
exec dbms_backup_restore.resetcfilesection(1)
exec sys.dbms_lock.sleep(0)
exec sys.dbms_rls.drop_policy('ZOWN','T','P')
exec dbms_resource_manager.create_pending_area
exec dbms_logmnr.end_logmnr
declare n number; begin n := dbms_flashback.get_system_change_number; end;
/
declare n number; begin n := dbms_flashback.get_system_change_number(); end;
/
select dbms_flashback.get_system_change_number from dual;
select dbms_lock.request(1) from dual;
select dbms_crypto.hash(utl_raw.cast_to_raw('a'),2) from dual;
select dbms_random.string('A',0) from dual;
create procedure zp as begin dbms_lock.sleep(0); end;
/
show errors
desc dbms_lock
connect zdb/"Zmv#2026x"
exec dbms_lock.sleep(0)
exec dbms_rls.drop_policy('ZOWN','T','P')
exec dbms_system.ksdwrt(2,'x')
select dbms_random.string('A',0) from dual;
create procedure zdp as begin dbms_lock.sleep(0); end;
/
show errors
create procedure zdq as begin dbms_workload_repository.create_snapshot; end;
/
show errors
connect zown/"Zmv#2026x"
exec dbms_lock.sleep(0)
create procedure zop as begin dbms_lock.sleep(0); end;
/
exec zop
connect / as sysdba
revoke execute on dbms_lock from zown;
connect zown/"Zmv#2026x"
exec zop
exec dbms_lock.sleep(0)
connect / as sysdba
select grantee, privilege from dba_tab_privs where table_name='DBMS_RLS' and grantee like 'EXEC%';
select grantee, privilege from dba_tab_privs where table_name='DBMS_LOCK' and grantee in ('PUBLIC','DBA','EXECUTE_CATALOG_ROLE');
select grantee, privilege from dba_tab_privs where table_name='DBMS_STATS' and grantee='PUBLIC';
grant execute on dbms_lock to public;
connect zmv/"Zmv#2026x"
exec dbms_lock.sleep(0)
connect / as sysdba
revoke execute on dbms_lock from public;
drop user zmv cascade;
drop user zdb cascade;
drop user zown cascade;
