set lines 120 pages 100
column i format a10
column high_value format a20
create table ztp (a number) partition by list(a) (partition p1 values (1,2,3), partition pd values (default)) tablespace users;
create index zti on ztp(a) local;
insert into ztp values (1);
insert into ztp values (7);
insert into ztp values (8);
alter table ztp split partition pd values (2) into (partition p3, partition pd);
alter table ztp split partition pd values (default) into (partition p3, partition pd);
alter table ztp split partition p1 values (default) into (partition p3, partition p1);
alter table ztp split partition p1 values (9) into (partition p3, partition p1);
alter table ztp split partition p1 values (1,2,3) into (partition p3, partition p1);
alter table ztp split partition p1 values (3,1) into (partition p3, partition p1);
select partition_name i,status,high_value from user_ind_partitions where index_name='ZTI' order by partition_position;
alter table ztp split partition pd values (7,5) into (partition p7, partition pd);
select partition_name i,status,high_value from user_ind_partitions where index_name='ZTI' order by partition_position;
select a from ztp partition (p7);
select a from ztp partition (pd);
alter table ztp merge partitions p7, pd into partition pd;
select partition_name i,status,high_value from user_ind_partitions where index_name='ZTI' order by partition_position;
alter table ztp merge partitions p3, pd into partition pz;
select partition_name i,status,high_value from user_ind_partitions where index_name='ZTI' order by partition_position;
alter table ztp add partition p10 values (10);
drop table ztp purge;
set lines 120 pages 100
column i format a10
column high_value format a20
create table ztp (a number) partition by list(a) (partition p1 values (1), partition p2 values (2), partition p3 values (3), partition p4 values (4)) tablespace users;
alter table ztp merge partitions p1, p3 into partition p1;
select partition_name i,high_value from user_tab_partitions where table_name='ZTP' order by partition_position;
alter table ztp merge partitions p4, p2 into partition p4;
select partition_name i,high_value from user_tab_partitions where table_name='ZTP' order by partition_position;
alter table ztp merge partitions p4, p1 into partition px;
select partition_name i,high_value from user_tab_partitions where table_name='ZTP' order by partition_position;
drop table ztp purge;
create table ztp (v varchar2(5)) partition by list(v) (partition p1 values ('a'), partition p2 values ('b')) tablespace users;
alter table ztp split partition p1 values ('z') into (partition p3, partition p1);
alter table ztp merge partitions p1, p9 into partition p1;
alter table ztp merge partitions p1, p1 into partition p1;
drop table ztp purge;
set lines 120 pages 100
column i format a10
column high_value format a20
create table ztp (a number) partition by list(a) (partition p1 values (1), partition p2 values (2), partition p3 values (3), partition p4 values (4)) tablespace users;
alter table ztp merge partitions p1, p3 into partition px;
select partition_name i,high_value from user_tab_partitions where table_name='ZTP' order by partition_position;
drop table ztp purge;
create table ztp (a number) partition by list(a) (partition p1 values (1), partition p2 values (2), partition p3 values (3), partition p4 values (4)) tablespace users;
alter table ztp merge partitions p3, p1 into partition px;
select partition_name i,high_value from user_tab_partitions where table_name='ZTP' order by partition_position;
drop table ztp purge;
create table ztp (a number) partition by list(a) (partition p1 values (1), partition p2 values (2), partition p3 values (3), partition p4 values (4)) tablespace users;
alter table ztp merge partitions p1, p3 into partition p3;
select partition_name i,high_value from user_tab_partitions where table_name='ZTP' order by partition_position;
drop table ztp purge;
create table ztp (a number) partition by list(a) (partition p1 values (1), partition p2 values (2), partition p3 values (3), partition p4 values (4)) tablespace users;
alter table ztp merge partitions p3, p1 into partition p1;
select partition_name i,high_value from user_tab_partitions where table_name='ZTP' order by partition_position;
drop table ztp purge;
