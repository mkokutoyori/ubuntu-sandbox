set feedback off
exec dbms_application_info.set_client_info('m86A')
host sqlplus -s / as sysdba @/tmp/m86watch.sql
select 'm86a' from dual;
host sqlplus -s / as sysdba @/tmp/m86watch.sql
select 'm86b' from dual connect by level <= 2;
host sqlplus -s / as sysdba @/tmp/m86watch.sql
begin
  null; -- m86c
end;
/
host sqlplus -s / as sysdba @/tmp/m86watch.sql
select * from nosuch_m86;
host sqlplus -s / as sysdba @/tmp/m86watch.sql
commit;
host sqlplus -s / as sysdba @/tmp/m86watch.sql
create table m86t (n number);
host sqlplus -s / as sysdba @/tmp/m86watch.sql
alter table m86t add (m number);
host sqlplus -s / as sysdba @/tmp/m86watch.sql
select 1/0 from dual /* m86d */;
host sqlplus -s / as sysdba @/tmp/m86watch.sql
call dbms_application_info.set_action('m86e');
host sqlplus -s / as sysdba @/tmp/m86watch.sql
drop table m86t;
exit
