set feedback on
connect u77s/u77s@localhost:1521/FREEPDB1
show con_name
select * from global_name;
select sys_context('USERENV', 'CON_NAME') from dual;
exit
