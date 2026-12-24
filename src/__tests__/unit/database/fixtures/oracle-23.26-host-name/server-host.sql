set feedback on linesize 200
column machine format a20
column program format a34
column terminal format a10
column host_name format a20
column host_id format a20
column host_address format a20
column server_host format a20
select host_name from v$instance;
select sys_context('userenv','server_host') server_host from dual;
select machine, program, terminal, type from v$session where program like '%(PMON)%';
select program, terminal, pname from v$process where pname = 'PMON';
select p.program, p.terminal from v$process p where p.addr = (select paddr from v$session where sid = sys_context('userenv','sid'));
select host_name, platform_name from dba_hist_database_instance where rownum = 1;
select host_id, host_address from v$diag_alert_ext where rownum = 1;
connect system/oracle@//localhost:1521/FREEPDB1
select p.program, p.terminal from v$process p where p.addr = (select paddr from v$session where sid = sys_context('userenv','sid'));
select sys_context('userenv','server_host') server_host from dual;
exit
