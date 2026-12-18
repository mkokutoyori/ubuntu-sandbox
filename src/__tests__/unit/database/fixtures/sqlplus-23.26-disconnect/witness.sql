set feedback on
alter session set container = FREEPDB1;
create user u73b identified by u73b;
grant create session, select_catalog_role to u73b;
connect u73b/u73b@//localhost:1521/FREEPDB1
select count(*) from v$session where username = 'U73B';
connect u73b/u73b@//localhost:1521/FREEPDB1
select count(*) from v$session where username = 'U73B';
disconnect
connect u73b/u73b@//localhost:1521/FREEPDB1
select count(*) from v$session where username = 'U73B';
connect / as sysdba
alter session set container = FREEPDB1;
select count(*) from v$session where username = 'U73B';
drop user u73b cascade;
exit
