col n format a8
col f format a60
create tablespace zt datafile '/opt/oracle/oradata/ORCL/zt1.dbf' size 5m;
alter tablespace zt drop datafile '/opt/oracle/oradata/ORCL/zt1.dbf';
alter tablespace zt add datafile '/opt/oracle/oradata/ORCL/zt2.dbf' size 5m;
alter tablespace zt drop datafile '/opt/oracle/oradata/ORCL/zt1.dbf';
alter tablespace zt drop datafile '/opt/oracle/oradata/ORCL/zt9.dbf';
alter tablespace zt drop datafile '/opt/oracle/oradata/ORCL/users01.dbf';
alter tablespace zt drop datafile '/opt/oracle/oradata/ORCL/zt2.dbf';
select substr(file_name,-7) f from dba_data_files where tablespace_name='ZT';
host ls /opt/oracle/oradata/ORCL | grep zt
alter tablespace system drop datafile 1;
alter tablespace temp add tempfile '/opt/oracle/oradata/ORCL/ztemp.dbf' size 5m;
alter tablespace temp drop tempfile '/opt/oracle/oradata/ORCL/ztemp.dbf';
alter tablespace temp drop tempfile '/opt/oracle/oradata/ORCL/ztemp.dbf';
drop tablespace zt including contents and datafiles;
