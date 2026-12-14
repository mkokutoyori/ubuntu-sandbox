set feedback on
show con_name
select * from global_name;
select sys_context('USERENV', 'CON_NAME') from dual;
exit
