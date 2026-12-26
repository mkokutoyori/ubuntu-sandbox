set lines 150 pages 0 tab off
select p.grantee||'|'||p.privilege||'|'||p.admin_option from dba_sys_privs p, dba_users u where p.grantee = u.username and u.oracle_maintained='Y' and u.username not in ('SYS','SYSTEM') order by 1;
set lines 150 pages 0 tab off
select p.grantee||'|'||p.granted_role||'|'||p.admin_option||'|'||p.default_role from dba_role_privs p, dba_users u where p.grantee = u.username and u.oracle_maintained='Y' and u.username not in ('SYS','SYSTEM') order by 1;
