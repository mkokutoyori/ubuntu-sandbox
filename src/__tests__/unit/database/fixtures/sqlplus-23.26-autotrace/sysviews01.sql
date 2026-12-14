set tab off
select name from sys.v_$statname where name = 'redo size';
select username from sys.dba_users where username = 'SYS';
select count(*) from sys.user_tables where table_name = 'NOSUCH70';
select count(*) from sys.v$mystat where rownum = 1;
alter session set container = FREEPDB1;
create user u70 identified by u70;
grant create session to u70;
connect u70/u70@localhost:1521/FREEPDB1
select count(*) from sys.user_tables where table_name = 'NOSUCH70';
select username from sys.all_users where username = 'U70';
select name from sys.v_$statname where name = 'redo size';
select username from sys.dba_users where username = 'SYS';
connect / as sysdba
alter session set container = FREEPDB1;
drop user u70 cascade;
exit
