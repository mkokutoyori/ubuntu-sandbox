set lines 140 pages 100
col subpartition_name format a12
col partition_name format a12
col index_name format a12
create user zerr identified by "Zerr#2026x" quota unlimited on users;
create table zerr.zs (id number, n number) partition by range (id) subpartition by hash (n) (partition p1 values less than (10) (subpartition s1, subpartition s2), partition p2 values less than (20) (subpartition s3));
create table zerr.zx (id number, n number);
insert into zerr.zs select 1, level from dual connect by level < 9;
insert into zerr.zs values (11, 1);
insert into zerr.zx values (12, 5);
commit;
create index zerr.zsi on zerr.zs (n) local;
create index zerr.zsg on zerr.zs (id);
create index zerr.zxi on zerr.zx (n);
alter table zerr.zs exchange subpartition s3 with table zerr.zx including indexes;
select index_name, status from dba_indexes where owner = 'ZERR' order by 1;
select partition_name, status from dba_ind_partitions where index_name = 'ZSI' order by 1;
select subpartition_name, status from dba_ind_subpartitions where index_name = 'ZSI' order by 1;
alter table zerr.zs exchange subpartition s3 with table zerr.zx;
select index_name, status from dba_indexes where owner = 'ZERR' order by 1;
select subpartition_name, status from dba_ind_subpartitions where index_name = 'ZSI' order by 1;
alter index zerr.zsi rebuild partition p2;
alter index zerr.zsi rebuild;
alter index zerr.zsi rebuild subpartition nosuch;
alter index zerr.zsi rebuild subpartition s3;
alter index zerr.zsg rebuild;
alter index zerr.zsg rebuild subpartition s3;
alter index zerr.zxi rebuild;
alter index zerr.zxi rebuild subpartition s3;
select subpartition_name, status from dba_ind_subpartitions where index_name = 'ZSI' order by 1;
alter index zerr.zsi modify subpartition s1 unusable;
alter index zerr.zsi modify partition p1 unusable;
alter index zerr.zsi modify subpartition nosuch unusable;
select subpartition_name, status from dba_ind_subpartitions where index_name = 'ZSI' order by 1;
alter table zerr.zs exchange subpartition s3 with table zerr.zx including indexes update global indexes;
select index_name, status from dba_indexes where owner = 'ZERR' order by 1;
alter index zerr.zsi unusable;
select subpartition_name, status from dba_ind_subpartitions where index_name = 'ZSI' order by 1;
alter index zerr.zsi rebuild subpartition s1 tablespace users;
create table zerr.zy (id number, n number) partition by hash (n) (partition h1, partition h2);
create index zerr.zyi on zerr.zy (n) local;
insert into zerr.zy select 3, level from dual connect by level < 4;
alter table zerr.zs exchange partition p1 with table zerr.zy including indexes;
select subpartition_name, status from dba_ind_subpartitions where index_name = 'ZSI' order by 1;
select partition_name, status from dba_ind_partitions where index_name = 'ZYI' order by 1;
alter table zerr.zs exchange partition p1 with table zerr.zy;
select subpartition_name, status from dba_ind_subpartitions where index_name = 'ZSI' order by 1;
select partition_name, status from dba_ind_partitions where index_name = 'ZYI' order by 1;
drop user zerr cascade;
exit
