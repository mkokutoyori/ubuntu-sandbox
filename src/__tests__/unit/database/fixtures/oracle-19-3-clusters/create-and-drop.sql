set lines 170 pages 100
create cluster system.zcl (dept number(4)) size 512;
create index system.zcli on cluster system.zcl;
create table system.zt1 (id number, dept number(4)) cluster system.zcl (dept);
create table system.zt2 (dept number(4) primary key, name varchar2(10)) cluster system.zcl (dept);
insert into system.zt2 values (10, 'A');
insert into system.zt1 values (1, 10);
select a.id, b.name from system.zt1 a, system.zt2 b where a.dept = b.dept;
column cluster_name format a10
column table_name format a10
column index_name format a10
select cluster_name, cluster_type, function, hashkeys, key_size, tablespace_name from dba_clusters where owner = 'SYSTEM' and cluster_name like 'Z%';
select table_name, cluster_name from dba_tables where owner = 'SYSTEM' and table_name like 'ZT_' order by 1;
select index_name, index_type, table_name, table_type, uniqueness from dba_indexes where index_name = 'ZCLI';
column clu_column_name format a10
column tab_column_name format a10
select cluster_name, clu_column_name, table_name, tab_column_name from dba_clu_columns where owner = 'SYSTEM' and cluster_name like 'Z%' order by 3;
select object_name, object_type from dba_objects where object_name = 'ZCL';
drop cluster system.zcl;
drop cluster system.zcl including tables;
drop cluster system.zcl including tables cascade constraints;
create cluster system.zch (k number) hashkeys 100;
create cluster system.zch (k number) hashkeys 100;
create table system.zt3 (k number, v number) cluster system.zch (k);
insert into system.zt3 values (1, 2);
select cluster_name, cluster_type, function, hashkeys, key_size from dba_clusters where cluster_name = 'ZCH';
truncate table system.zt3;
truncate cluster system.zch;
create index system.zchi on cluster system.zch;
drop cluster system.zch including tables;
create cluster system.zcx (k number);
create table system.zt4 (k number) cluster system.zcx (k);
insert into system.zt4 values (1);
create table system.zt5 (k varchar2(5)) cluster system.zcx (k);
create table system.zt5 (k number) cluster system.zcx (zz);
create table system.zt5 (k number) cluster system.znone (k);
drop cluster system.zcx including tables;
drop cluster system.znone;
select count(*) from dba_tables where owner = 'SYSTEM' and table_name like 'ZT_';
