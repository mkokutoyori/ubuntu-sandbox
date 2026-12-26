col n format a8
col f format a60
create tablespace zt;
create tablespace zt datafile size 10m;
create temporary tablespace zt;
create tablespace zt size 10m;
create tablespace zt datafile '/opt/oracle/oradata/ORCL/zt1.dbf' size 5m zorg;
create tablespace zt tempfile '/opt/oracle/oradata/ORCL/zt1.dbf' size 5m;
create temporary tablespace zt datafile '/opt/oracle/oradata/ORCL/zt1.dbf' size 5m;
alter system set db_create_file_dest='/opt/oracle/oradata' scope=memory;
create tablespace zt;
create temporary tablespace ztt;
create bigfile tablespace ztb;
create tablespace zt2 datafile size 10m offline;
alter tablespace zt add datafile size 3m;
select tablespace_name n, regexp_replace(file_name,'_[a-z0-9]{8}_','_X_') f, bytes, autoextensible, maxbytes, increment_by from dba_data_files where tablespace_name like 'ZT%' order by 1,3;
select tablespace_name n, regexp_replace(file_name,'_[a-z0-9]{8}_','_X_') f, bytes, autoextensible, maxbytes, increment_by from dba_temp_files where tablespace_name like 'ZT%' order by 1,3;
select tablespace_name n, status from dba_tablespaces where tablespace_name like 'ZT%' order by 1;
drop tablespace zt;
drop tablespace zt2;
drop tablespace ztt;
drop tablespace ztb;
host ls /opt/oracle/oradata/ORCL/datafile
alter system set db_create_file_dest='' scope=memory;
