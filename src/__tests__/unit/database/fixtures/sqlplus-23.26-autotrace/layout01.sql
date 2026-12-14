set tab off
set linesize 150
create table at70 (a number, b varchar2(10));
insert into at70 select level, 'v' || level from dual connect by level <= 8;
commit;
set autotrace traceonly statistics
select a from at70;
select a from at70 where a = 99;
set autotrace on statistics
select a from at70 where a = 99;
set feedback off
select a from at70 where a = 1;
set feedback on
set autotrace traceonly explain
update at70 set b = 'w' where a = 1;
select b from at70 where a = 1;
set autotrace off
select b from at70 where a = 1;
set autotrace on explain explain
show autotrace
set autotrace on stat exp
show autotrace
set autotrace onx
set autotrace trac
set autotrace trace
show autotrace
set autotrace ex
set autotrace on ex
show autotrace
set autotrace on sta
show autotrace
set autotrace on statistics heading off
show autotrace
show heading
set heading on
set autotrace off
show autot
drop table at70 purge;
exit
