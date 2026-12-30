set lines 150 pages 100
col segment_name format a12
col file_name format a50
create tablespace zts datafile '/opt/oracle/oradata/zts1.dbf' size 5m, '/opt/oracle/oradata/zts2.dbf' size 5m;
create user zerr identified by "Zerr#2026x" quota unlimited on users quota unlimited on zts;
create table zerr.zt (id number) tablespace zts;
select segment_name, extents, blocks from dba_segments where owner = 'ZERR';
alter table zerr.zt allocate extent;
select segment_name, extents, blocks from dba_segments where owner = 'ZERR';
alter table zerr.zt allocate extent (size 200k);
select segment_name, extents, blocks from dba_segments where owner = 'ZERR';
alter table zerr.zt allocate extent (datafile '/opt/oracle/oradata/zts2.dbf');
alter table zerr.zt allocate extent (size 1m datafile '/opt/oracle/oradata/zts2.dbf');
select segment_name, extents, blocks from dba_segments where owner = 'ZERR';
select extent_id, blocks, relative_fno - min(relative_fno) over () f from dba_extents where owner = 'ZERR' order by 1;
alter table zerr.zt allocate extent (datafile '/opt/oracle/oradata/nosuch.dbf');
alter table zerr.zt allocate extent (datafile '/opt/oracle/oradata/ORCLCDB/system01.dbf');
alter table zerr.zt allocate extent (size 10m);
alter table zerr.zt allocate extent (size 0);
alter table zerr.zt allocate extent (instance 1);
alter table zerr.zt allocate extent (sizz 3);
alter table zerr.zt allocate extent ();
alter table zerr.zt deallocate unused;
select segment_name, extents, blocks from dba_segments where owner = 'ZERR';
alter table zerr.zt allocate extent (size 1m);
alter table zerr.zt deallocate unused keep 500k;
select segment_name, extents, blocks from dba_segments where owner = 'ZERR';
create index zerr.zi on zerr.zt (id) tablespace zts;
alter index zerr.zi allocate extent (size 100k);
alter index zerr.zi deallocate unused;
select segment_name, extents, blocks from dba_segments where owner = 'ZERR' order by 1;
create table zerr.zq (id number) partition by range (id) (partition p1 values less than (10) tablespace zts);
alter table zerr.zq allocate extent;
alter table zerr.zq modify partition p1 allocate extent (size 64k);
select segment_name, partition_name, extents, blocks from dba_segments where owner = 'ZERR' and segment_name = 'ZQ';
create user zerq identified by "Zerr#2026x" default tablespace zts quota 128k on zts;
create table zerq.zt (id number);
alter table zerq.zt allocate extent;
alter table zerq.zt allocate extent;
alter table zerq.zt allocate extent;
drop user zerq cascade;
drop user zerr cascade;
drop tablespace zts including contents and datafiles;
exit
