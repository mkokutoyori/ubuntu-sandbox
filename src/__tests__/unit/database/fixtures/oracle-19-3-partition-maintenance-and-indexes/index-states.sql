set lines 120 pages 100
column partition_name format a10
column index_name format a10
column high_value format a12
create table ztp (a number, b number) partition by range(a) (partition p1 values less than (10), partition p2 values less than (20), partition pm values less than (maxvalue)) tablespace users;
create index zti on ztp(a) local;
create index ztg on ztp(b);
insert into ztp values (1,1);
insert into ztp values (12,2);
insert into ztp values (17,3);
insert into ztp values (30,4);
commit;
alter table ztp split partition p2 at (15) into (partition p2a, partition p2b);
select partition_name,partition_position,status,high_value from user_ind_partitions where index_name='ZTI' order by partition_position;
select index_name,status from user_indexes where table_name='ZTP' order by 1;
alter index ztg rebuild;
alter index zti rebuild partition p2a;
alter index zti rebuild partition p2b;
alter table ztp split partition pm at (25);
select partition_position,status,high_value from user_ind_partitions where index_name='ZTI' order by partition_position;
select index_name,status from user_indexes where table_name='ZTP' order by 1;
alter index ztg rebuild;
alter table ztp merge partitions p2a, p2b into partition p2;
select partition_position,status,high_value from user_ind_partitions where index_name='ZTI' order by partition_position;
select index_name,status from user_indexes where table_name='ZTP' order by 1;
alter table ztp split partition p1 at (5) into (partition p1a, partition p1b) update indexes;
select partition_position,status from user_ind_partitions where index_name='ZTI' order by partition_position;
select index_name,status from user_indexes where table_name='ZTP' order by 1;
alter table ztp merge partitions p1a, p1b into partition p1 update global indexes;
select partition_position,status from user_ind_partitions where index_name='ZTI' order by partition_position;
select index_name,status from user_indexes where table_name='ZTP' order by 1;
alter table ztp truncate partition p1;
select partition_position,status from user_ind_partitions where index_name='ZTI' order by partition_position;
select index_name,status from user_indexes where table_name='ZTP' order by 1;
alter index ztg rebuild;
alter table ztp drop partition p2;
select partition_position,status from user_ind_partitions where index_name='ZTI' order by partition_position;
select index_name,status from user_indexes where table_name='ZTP' order by 1;
drop table ztp purge;
create table ztp (a number) partition by list(a) (partition p1 values (1,2), partition pd values (default)) tablespace users;
create index zti on ztp(a) local;
insert into ztp values (1);
alter table ztp split partition p1 values (2) into (partition p1a, partition p1b);
select partition_name,status from user_ind_partitions where index_name='ZTI' order by partition_position;
alter table ztp split partition pd values (3) into (partition p3, partition pd);
select partition_name,status from user_ind_partitions where index_name='ZTI' order by partition_position;
insert into ztp values (1);
drop table ztp purge;
