col n format a8
col f format a60
create tablespace zt datafile '/opt/oracle/oradata/ORCL/zt1.dbf' size 5m, '/opt/oracle/oradata/ORCL/zt2.dbf' size 5m;
alter tablespace zt end backup;
alter tablespace zt begin backup;
alter tablespace zt begin backup;
select substr(d.name,-7) f, b.status, nvl2(b.time,'set','null') t from v$backup b join v$datafile d on d.file#=b.file# where d.name like '%/zt%' order by 1;
alter tablespace zt offline;
alter tablespace zt read only;
drop tablespace zt including contents and datafiles;
shutdown immediate
alter tablespace zt end backup;
select substr(d.name,-7) f, b.status, nvl2(b.time,'set','null') t from v$backup b join v$datafile d on d.file#=b.file# where d.name like '%/zt%' order by 1;
alter database end backup;
alter database begin backup;
alter database begin backup;
select count(*) from v$backup where status='NOT ACTIVE';
alter database end backup;
select count(*) from v$backup where status='ACTIVE';
alter tablespace zt begin backup;
alter database end backup;
alter tablespace zt read only;
alter tablespace zt begin backup;
alter tablespace zt end backup;
alter tablespace zt read write;
alter tablespace zt offline;
alter tablespace zt begin backup;
alter tablespace zt end backup;
alter tablespace zt online;
alter tablespace temp begin backup;
alter tablespace nope begin backup;
drop tablespace zt including contents and datafiles;
