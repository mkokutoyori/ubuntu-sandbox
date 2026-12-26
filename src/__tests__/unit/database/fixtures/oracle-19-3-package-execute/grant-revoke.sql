set lines 200 pages 50
create user zown identified by "Zmv#2026x";
grant create session, create procedure, create table, create synonym to zown;
create user zmv identified by "Zmv#2026x";
grant create session to zmv;
create user zdb identified by "Zmv#2026x";
grant dba to zdb;
create directory zdir as '/tmp';
grant read, write on directory zdir to zown;
connect zmv/"Zmv#2026x"
revoke read on directory zdir from zown;
revoke read on directory nodir from zown;
revoke execute on dbms_lock from zown;
revoke execute on dbms_output from public;
revoke execute on nosuch from public;
revoke execute on sys.dbms_output from public;
revoke select on dual from public;
revoke select on zown.nosuch from public;
connect zdb/"Zmv#2026x"
grant read on directory nodir to zmv;
grant select on directory zdir to zmv;
grant read on directory zdir to zmv;
grant execute on dbms_lock to zmv;
grant execute on dbms_errlog to zmv;
grant execute on dbms_lock to zmv with grant option;
grant execute on dbms_datapump_utl to zmv;
grant execute on sys.dbms_datapump_utl to zmv;
grant select on dbms_lock to zmv;
grant all on dbms_lock to zmv;
select table_name, owner, privilege, grantable, grantor, type from dba_tab_privs where grantee='ZMV' order by 1,3;
revoke read on directory nodir from zmv;
revoke write on directory zdir from zmv;
revoke read on directory zdir from zmv;
revoke execute on dbms_lock from zmv;
revoke execute on dbms_lock from zmv;
revoke execute on dbms_datapump_utl from zmv;
revoke execute on sys.dbms_datapump_utl from zmv;
revoke all on dbms_errlog from zmv;
revoke all on dbms_errlog from zmv;
select table_name, owner, privilege, grantable, grantor, type from dba_tab_privs where grantee='ZMV' order by 1,3;
grant execute on dbms_lock to zown;
connect zown/"Zmv#2026x"
create table t1(x number);
create synonym s1 for t1;
grant select on s1 to zmv;
revoke select on s1 from zmv;
revoke select on s1 from zmv;
create procedure zp as begin dbms_lock.sleep(0); end;
/
create procedure zq as begin zp; end;
/
exec zp
connect / as sysdba
revoke execute on dbms_lock from zown;
select object_name, status from dba_objects where owner='ZOWN' order by 1;
connect zown/"Zmv#2026x"
exec zp
exec zq
connect / as sysdba
grant execute on dbms_lock to zown;
select object_name, status from dba_objects where owner='ZOWN' order by 1;
connect zown/"Zmv#2026x"
exec zq
connect / as sysdba
drop directory zdir;
drop user zmv;
drop user zdb;
drop user zown cascade;
