set lines 170 pages 100
col table_name format a10
col d format a14
col i format a14
create table system.z1 (a number) parallel (degree 3 instances 2);
create table system.z2 (a number) parallel (degree default instances default);
create table system.z3 (a number) parallel (degree 4);
create table system.z4 (a number) parallel (zorg 4);
create table system.z5 (a number) parallel (degree);
create table system.z6 (a number) parallel (degree 4 zorg);
create table system.z7 (a number) parallel (instances 2);
create table system.z8 (a number) parallel ();
create table system.z9 (a number) parallel 5;
select table_name, '[' || degree || ']' d, '[' || instances || ']' i from dba_tables where owner = 'SYSTEM' and table_name like 'Z_' order by 1;
begin for r in (select table_name t from dba_tables where owner = 'SYSTEM' and table_name like 'Z_') loop execute immediate 'drop table system.' || r.t || ' purge'; end loop; end;
/
