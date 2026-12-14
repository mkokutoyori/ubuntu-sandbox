set tab off
set linesize 150
create table at69 (a number, b varchar2(10));
insert into at69 values (1, 'x');
insert into at69 values (2, 'y');
commit;
show autotrace
set autotrace on explain
show autotrace
select a from at69 where a = 1;
set autotrace traceonly explain
show autotrace
select a from at69 where a = 1;
set autotrace on statistics
show autotrace
select a from at69 where a = 1;
set autotrace on
show autotrace
select a from at69 where a = 1;
set autotrace traceonly
show autotrace
select a from at69;
set autotrace off
show autotrace
drop table at69 purge;
exit
