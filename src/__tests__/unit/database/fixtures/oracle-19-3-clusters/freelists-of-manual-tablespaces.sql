set lines 170 pages 100
col table_name format a10
col t format a10
col segment_name format a12
create table system.zt0 (d number(4), s varchar2(5), primary key (d));
create table system.zt1 (d number(4), s varchar2(5)) pctused 55 tablespace system;
create table system.zt2 (d number(4), s varchar2(5)) pctused 55 tablespace users;
insert into system.zt2 values (1,1);
select table_name, tablespace_name t, pct_used, freelists, freelist_groups, segment_created from dba_tables where owner='SYSTEM' and table_name like 'ZT_' order by 1;
select pct_free, freelists, freelist_groups from dba_indexes where owner='SYSTEM' and table_name like 'ZT_' order by 1;
select segment_name, segment_subtype, freelists, freelist_groups from dba_segments where owner = 'SYSTEM' and segment_name like 'ZT_' order by 1;
drop table system.zt0 purge;
drop table system.zt1 purge;
drop table system.zt2 purge;
