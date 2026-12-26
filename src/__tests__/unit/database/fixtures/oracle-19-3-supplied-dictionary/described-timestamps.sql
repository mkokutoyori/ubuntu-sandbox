set lines 170 pages 100 tab off
col owner format a10
col table_name format a24
col table_owner format a11
col synonym_name format a22
col object_name format a22
col object_type format a12
col view_name format a22
col column_name format a22
col data_type format a24
col collation format a15
col character_set_name format a8
col privilege format a10
col qualified_col_name format a22
col text_vc format a165
col sharing format a14
col evaluation_edition format a5
col db_link format a5
create table system.zt (a timestamp, b timestamp(3), c timestamp with time zone, d interval day to second, e timestamp(0) with local time zone);
desc system.zt
create view system.zv as select * from system.zt;
desc system.zv
desc dba_scheduler_jobs
desc dba_hist_snapshot
drop view system.zv;
drop table system.zt purge;
