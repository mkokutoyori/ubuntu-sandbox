set lines 170 pages 100
col c format a9
col d format a14
col i format a14
create table system.z1 (a number);
alter table system.z1 parallel 4;
alter table system.z1 cache;
select '[' || degree || ']' d, '[' || instances || ']' i, '[' || cache || ']' c from dba_tables where owner = 'SYSTEM' and table_name = 'Z1';
alter table system.z1 parallel (degree 2 instances 3) nocache;
select '[' || degree || ']' d, '[' || instances || ']' i, '[' || cache || ']' c from dba_tables where owner = 'SYSTEM' and table_name = 'Z1';
alter table system.z1 noparallel;
select '[' || degree || ']' d, '[' || instances || ']' i, '[' || cache || ']' c from dba_tables where owner = 'SYSTEM' and table_name = 'Z1';
alter table system.z1 parallel;
select '[' || degree || ']' d, '[' || instances || ']' i, '[' || cache || ']' c from dba_tables where owner = 'SYSTEM' and table_name = 'Z1';
drop table system.z1 purge;
