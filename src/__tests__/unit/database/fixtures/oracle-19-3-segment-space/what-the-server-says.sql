set lines 150 pages 100 feedback on
col segment_name format a5
col partition_name format a5
create tablespace zts datafile '/opt/oracle/oradata/zts1.dbf' size 20m;
create user zerr identified by "Zerr#2026x" quota unlimited on users quota unlimited on zts;
create table zerr.zt (id number, t varchar2(1000)) tablespace zts;
create index zerr.zi on zerr.zt (id) tablespace zts;
prompt == index
alter index zerr.zi allocate extent (size 200k);
select segment_name, extents, blocks from dba_segments where owner = 'ZERR' order by 1;
alter index zerr.zi allocate extent (sizz 3);
alter index zerr.zi allocate extent (datafile '/opt/oracle/oradata/nosuch.dbf');
alter index zerr.zi allocate extent (size 100m);
alter index zerr.zi rebuild;
select segment_name, extents, blocks from dba_segments where owner = 'ZERR' order by 1;
prompt == growth
alter table zerr.zt allocate extent (size 1m);
insert into zerr.zt select level, rpad('x', 900, 'x') from dual connect by level <= 200;
commit;
select segment_name, extents, blocks from dba_segments where owner = 'ZERR' and segment_name = 'ZT';
alter table zerr.zt deallocate unused keep 1m;
select segment_name, extents, case when blocks between 160 and 168 then 'cut' end s from dba_segments where owner = 'ZERR' and segment_name = 'ZT';
alter table zerr.zt deallocate unused keep 0;
select segment_name, case when extents between 4 and 7 then 'small' end s from dba_segments where owner = 'ZERR' and segment_name = 'ZT';
prompt == truncate
alter table zerr.zt allocate extent (size 1m);
truncate table zerr.zt reuse storage;
select segment_name, extents, blocks from dba_segments where owner = 'ZERR' and segment_name = 'ZT';
truncate table zerr.zt;
select segment_name, extents, blocks from dba_segments where owner = 'ZERR' and segment_name = 'ZT';
prompt == move
alter table zerr.zt allocate extent (size 500k);
alter table zerr.zt move;
select segment_name, extents, blocks from dba_segments where owner = 'ZERR' and segment_name = 'ZT';
alter table zerr.zt allocate extent (size 500k);
alter table zerr.zt enable row movement;
alter table zerr.zt shrink space;
select segment_name, extents, blocks from dba_segments where owner = 'ZERR' and segment_name = 'ZT';
prompt == words
alter table zerr.zt deallocate;
alter table zerr.zt deallocate unused keep;
alter table zerr.zt deallocate unused keep abc;
alter table zerr.zt allocate;
alter table zerr.zt allocate extent (size);
alter table zerr.zt allocate extent (size 64k size 64k);
alter table zerr.zt allocate extent (datafile 3);
alter table zerr.zt allocate extent (instance 1 size 64k);
alter table zerr.zt allocate extent size 64k;
alter table zerr.nosuch allocate extent;
prompt == partitions
create table zerr.zq (id number) tablespace zts partition by range (id) (partition p1 values less than (10), partition p2 values less than (20));
create index zerr.zqi on zerr.zq (id) local tablespace zts;
alter table zerr.zq allocate extent;
alter table zerr.zq deallocate unused;
alter index zerr.zqi allocate extent;
alter table zerr.zq modify partition p1 allocate extent (size 64k);
select segment_name, partition_name, extents, blocks from dba_segments where owner = 'ZERR' and segment_name like 'ZQ%' order by 1, 2;
alter table zerr.zq modify partition p1 allocate extent (size 100m);
alter index zerr.zqi modify partition p1 allocate extent (size 100k);
alter table zerr.zq modify partition nosuch allocate extent;
alter table zerr.zq modify partition p1 deallocate unused;
alter index zerr.zqi modify partition p1 deallocate unused;
select segment_name, partition_name, extents, blocks from dba_segments where owner = 'ZERR' and segment_name like 'ZQ%' order by 1, 2;
prompt == temporary
create global temporary table zerr.zg (id number);
alter table zerr.zg allocate extent;
alter table zerr.zg deallocate unused;
drop user zerr cascade;
drop tablespace zts including contents and datafiles;
exit
