set lines 170 pages 100
create cluster system.zh4 (a number(5)) size 600;
create index system.zhi on cluster system.zh4;
create table system.zt (a number(5), b varchar2(200)) cluster system.zh4 (a);
create table system.zu (a number(5), b varchar2(200)) cluster system.zh4 (a);
insert into system.zt select mod(level, 20), rpad('x', 200, 'x') from dual connect by level <= 2000;
insert into system.zu values (1, 'q');
commit;
analyze cluster system.zh4 compute statistics;
select table_name, num_rows from dba_tables where table_name in ('ZT', 'ZU') order by 1;
select index_name, distinct_keys, num_rows from dba_indexes where index_name = 'ZHI';
analyze cluster system.zh4 delete statistics;
select table_name, num_rows from dba_tables where table_name in ('ZT', 'ZU') order by 1;
analyze cluster system.zh4 validate structure;
analyze cluster zh4 validate structure;
analyze cluster system.zt compute statistics;
analyze cluster system.zh4;
drop cluster system.zh4 including tables;
