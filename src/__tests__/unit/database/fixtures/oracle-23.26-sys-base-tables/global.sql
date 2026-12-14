set feedback on
select * from global_name;
desc global_name
show con_name
alter session set container = FREEPDB1;
select * from global_name;
create user u77g identified by u77g;
grant create session to u77g;
connect u77g/u77g@localhost:1521/FREEPDB1
show con_name
select * from global_name;
select global_name from sys.global_name;
select sys_context('USERENV', 'CON_NAME') from dual;
desc sys.obj$
select count(*) from sys.obj$;
connect / as sysdba
alter session set container = FREEPDB1;
drop user u77g cascade;
exit
