set feedback on
alter session set container = FREEPDB1;
create user u75h identified by u75h;
grant create session to u75h;
create user u75i identified by u75i;
grant create session, select any dictionary to u75i;
create user u75j identified by u75j;
grant create session, select_catalog_role to u75j;
connect u75h/u75h@localhost:1521/FREEPDB1
explain plan for select * from dual;
explain plan for select * from sys.dual;
explain plan for select table_name from user_tables;
explain plan for select username from all_users;
explain plan for select * from user_users;
explain plan for select * from nls_session_parameters;
explain plan for select * from session_privs;
explain plan for select * from dict;
explain plan for select * from tab;
explain plan for select * from dba_users;
explain plan for select * from user_nosuch;
explain plan for select 1 from dual where exists (select 1 from all_objects);
connect u75i/u75i@localhost:1521/FREEPDB1
explain plan for select table_name from user_tables;
explain plan for select username from all_users;
explain plan for select username from dba_users;
explain plan for select sid from v$session;
connect u75j/u75j@localhost:1521/FREEPDB1
explain plan for select username from dba_users;
explain plan for select sid from v$session;
connect / as sysdba
alter session set container = FREEPDB1;
drop user u75h cascade;
drop user u75i cascade;
drop user u75j cascade;
exit
