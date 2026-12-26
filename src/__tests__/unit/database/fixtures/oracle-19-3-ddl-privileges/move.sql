set verify off
create tablespace mt datafile '/tmp/mvd_a.dbf' size 5m;
column f new_value fno noprint
select file_id f from dba_data_files where tablespace_name='MT';
alter database move datafile;
alter database move datafile 1 to;
alter database move datafile zorg to '/tmp/x.dbf';
alter database move '/tmp/mvd_a.dbf' to '/tmp/x.dbf';
alter database move tempfile 1 to '/tmp/x.dbf';
alter database move datafile '/tmp/mvd_a.dbf' to '/tmp/x.dbf' zorg;
alter database move datafile '/tmp/mvd_a.dbf' to '/tmp/x.dbf' keep keep;
alter database move datafile '/tmp/none.dbf' to '/tmp/x.dbf';
alter database move datafile '' to '/tmp/x.dbf';
alter database move datafile '/tmp/mvd_a.dbf' to '';
alter database move datafile '/tmp/mvd_a.dbf' to '/tmp/mvd_a.dbf';
alter database move datafile '/tmp/mvd_a.dbf' to '/tmp';
alter database move datafile '/tmp/mvd_a.dbf' to '/zorg/z.dbf';
alter database move datafile '/tmp/mvd_a.dbf' to '/usr/z.dbf';
alter database move datafile '/tmp/mvd_a.dbf' to '/root/z.dbf';
alter tablespace mt offline;
alter database move datafile '/tmp/mvd_a.dbf' to '/tmp/mvd_b.dbf';
alter tablespace mt online;
alter tablespace mt read only;
alter database move datafile '/tmp/mvd_a.dbf' to '/tmp/mvd_b.dbf';
alter tablespace mt read write;
alter database move datafile &fno to '/tmp/mvd_c.dbf' keep;
alter database move datafile '/tmp/mvd_c.dbf' to '/tmp/mvd_b.dbf';
alter database move datafile '/tmp/mvd_c.dbf' to '/tmp/mvd_b.dbf' reuse keep;
alter database move datafile '/tmp/mvd_b.dbf' to '/tmp/mvd_c.dbf' reuse;
host ls /tmp | grep mvd_
host stat -c '%U %G %a %s' /tmp/mvd_c.dbf
alter database rename file '/tmp/a1.dbf', '/tmp/a2.dbf' to '/tmp/b1.dbf';
alter database rename file 7 to '/tmp/b1.dbf';
alter database rename file '/tmp/a1.dbf' '/tmp/b1.dbf';
alter database rename file '/tmp/a1.dbf' to '/tmp/b1.dbf';
alter database datafile 0 offline;
alter tablespace mt rename datafile '/tmp/a1.dbf' to '/tmp/b1.dbf';
drop tablespace mt including contents and datafiles;
