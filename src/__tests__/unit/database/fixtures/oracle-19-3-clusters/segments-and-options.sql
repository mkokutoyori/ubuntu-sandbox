set lines 170 pages 100
col single_table format a12
col dg format a14
col ins format a14
col ca format a9
col st format a9
create cluster system.zh1 (a number(5), b number(5)) hashkeys 7 hash is a size 200 cache parallel 3;
create cluster system.zh1 (a number(5), b number(5)) hashkeys 7 hash is mod(a + b, 7) size 200 cache parallel 3;
create cluster system.zh2 (a number(5), b number(5) sort) hashkeys 7 tablespace users;
create cluster system.zh3 (a number(5), b number(5) sort);
create cluster system.zh4 (a number(5)) index pctfree 20 initrans 4 storage (initial 128k) tablespace users;
select dbms_metadata.get_ddl('CLUSTER', 'ZH1', 'SYSTEM') from dual;
select dbms_metadata.get_ddl('CLUSTER', 'ZH2', 'SYSTEM') from dual;
select dbms_metadata.get_ddl('CLUSTER', 'ZH4', 'SYSTEM') from dual;
column cluster_name format a10
column tablespace_name format a10
column hash_expression format a30
column owner format a10
select cluster_name, pct_used, freelists, freelist_groups, initial_extent, ini_trans, pct_free, '[' || degree || ']' dg, '[' || instances || ']' ins, '[' || cache || ']' ca, '[' || single_table || ']' st, function from dba_clusters where cluster_name like 'ZH%' order by 1;
select * from dba_cluster_hash_expressions;
create bitmap index system.zhi on cluster system.zh4;
create index system.zhi on cluster system.zh4 reverse;
create index system.zhi on cluster system.zh4 invisible;
create index system.zhi on cluster system.zh4 initrans 5 tablespace users;
select dbms_metadata.get_ddl('INDEX', 'ZHI', 'SYSTEM') from dual;
alter index system.zhi rebuild;
alter cluster system.zh1 size 300;
alter cluster system.zh4 pctfree 5 cache;
alter cluster system.zh4 hashkeys 5;
create table system.zht (a number(5) primary key, b date) cluster system.zh4 (a);
column segment_name format a10
select segment_name, segment_type, tablespace_name, bytes, blocks, extents from dba_segments where owner = 'SYSTEM' and segment_name like 'ZH%' order by 1;
select cluster_name, column_name from (select table_name cluster_name, column_name, column_id from dba_tab_columns where owner = 'SYSTEM' and table_name like 'ZH_') order by 1, column_id;
select cluster_name, tablespace_name from user_tables where cluster_name is not null and table_name like 'ZH%';
desc system.zh1
select * from system.zh1;
insert into system.zh1 values (1, 2);
create view system.zhv as select * from system.zh1;
grant select on system.zh1 to scott;
alter table system.zht modify (a not null);
alter table system.zht modify (b timestamp);
alter table system.zht set unused (a);
alter table system.zht pctfree 5;
alter table system.zht nologging;
alter table system.zht shrink space;
alter table system.zht enable row movement;
alter table system.zht cache;
alter table system.zht allocate extent;
alter table system.zht compress;
alter table system.zht read only;
alter table system.zht read write;
create table system.zht3 (a number(5)) cluster system.zh4 (a) enable row movement;
create table system.zht4 (a number(5)) cluster system.zh4 (a) initrans 3;
create table system.zht4 (a number(5)) cluster system.zh4 (a) storage (initial 64k);
create table system.zht4 (a number(5)) cluster system.zh4 (a) compress;
create table system.zht4 (a number(5)) cluster system.zh4 (a) partition by range (a) (partition p values less than (5));
drop table system.zht purge;
drop cluster system.zh4 including tables;
drop table system.zht3;
drop cluster system.zh1;
drop cluster system.zh2;
drop cluster system.zh3;
set serveroutput on
begin execute immediate 'create cluster system.zh9 (a number)'; dbms_output.put_line('rc=' || sql%rowcount); execute immediate 'drop cluster system.zh9'; end;
/
