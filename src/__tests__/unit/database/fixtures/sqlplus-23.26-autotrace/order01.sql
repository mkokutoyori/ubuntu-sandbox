set tab off
set linesize 150
create table at70o (a number);
set timing on
set autotrace on
insert into at70o values (1);
select a from at70o;
set autotrace traceonly explain
select a from at70o;
set timing off
set autocommit on
set autotrace on statistics
insert into at70o values (2);
set autocommit off
set autotrace on explain
select a from at70o where a = 1;
set autotrace traceonly explain
select a from nosuch70;
set autotrace on statistics
select a from nosuch70;
set autotrace traceonly statistics
select a from at70o;
set autotrace off
drop table at70o purge;
exit
