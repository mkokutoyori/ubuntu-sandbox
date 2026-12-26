set lines 170 pages 100
col single_table format a12
col dg format a14
col ins format a14
col ca format a9
col st format a9
create cluster system.zcl (dept number(4), site varchar2(3));
desc dba_clusters
desc user_clusters
desc dba_clu_columns
desc user_clu_columns
desc dba_cluster_hash_expressions
create index system.zcli on cluster system.zcl;
create index system.zcli2 on cluster system.zcl;
create table system.zt1 (id number primary key, d number(4), s varchar2(3)) cluster system.zcl (d, s);
create table system.zt2 cluster system.zcl (d, s) as select 1 d, 'a' s from dual;
create table system.zt2 cluster system.zcl (d, s) as select cast(1 as number(4)) d, cast('a' as varchar2(3)) s from dual;
create table system.zt3 (d number(4)) cluster system.zcl (d);
create table system.zt3 (d number(4), s varchar2(3)) tablespace users cluster system.zcl (d, s);
create table system.zt3 (d number(4), s varchar2(3)) cluster system.zcl (d, s) tablespace users;
create table system.zt3 (d number(4), s varchar2(3)) cluster system.zcl (d, d);
create table system.zt3 (d number(3), s varchar2(3)) cluster system.zcl (d, s);
create table system.zt3 (d number(4), s varchar2(4)) cluster system.zcl (d, s);
create table system.zt3 (d number(4) not null, s char(3)) cluster system.zcl (d, s);
select * from system.zt2;
set numwidth 8
select * from dba_clusters where cluster_name = 'ZCL';
select object_name, object_type, status, temporary, generated, secondary, namespace, edition_name, sharing, editionable, oracle_maintained, application from dba_objects where object_name = 'ZCL';
column segment_name format a12
select segment_name, segment_type, tablespace_name, bytes from dba_segments where owner = 'SYSTEM' and segment_name like 'Z%' order by 1;
select table_name, tablespace_name, pct_free, ini_trans, cluster_name, cluster_owner from dba_tables where owner = 'SYSTEM' and table_name like 'ZT_' order by 1;
select dbms_metadata.get_ddl('CLUSTER', 'ZCL', 'SYSTEM') from dual;
select dbms_metadata.get_ddl('TABLE', 'ZT2', 'SYSTEM') from dual;
select dbms_metadata.get_ddl('INDEX', 'ZCLI', 'SYSTEM') from dual;
alter cluster system.zcl size 1024;
alter cluster system.zcl pctfree 20 pctused 50;
truncate cluster system.zcl;
truncate cluster system.zcl reuse storage;
select count(*) from system.zt2;
drop index system.zcli;
select count(*) from system.zt2;
insert into system.zt2 values (1, 'a');
create index system.zcli on cluster system.zcl tablespace users;
drop table system.zt2;
select count(*) from dba_recyclebin where original_name = 'ZT2';
create table system.zchild (id number references system.zt1);
drop cluster system.zcl including tables;
drop cluster system.zcl including tables cascade constraints;
drop table system.zchild purge;
