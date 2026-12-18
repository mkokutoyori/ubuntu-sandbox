set tab off
show user
set autotrace on statistics
connect system/x@localhost:1521/NOSUCH70
show user
show autotrace
select 1 a from dual;
connect / as sysdba
show user
set autotrace on statistics
connect sys/wrong@localhost:1521/FREEPDB1 as sysdba
show user
show autotrace
exit
