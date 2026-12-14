set tab off
set autotrace on statistics
connect / as sysdba
show autotrace
select 1 a from dual;
set autotrace on statistics
disconnect
show autotrace
select 1 a from dual;
connect / as sysdba
show autotrace
select 1 a from dual;
exit
