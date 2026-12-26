set lines 150 pages 100
col tablespace_name format a5
create tablespace zu1 datafile '/opt/oracle/oradata/zu1.dbf' size 5m uniform;
create tablespace zu2 datafile '/opt/oracle/oradata/zu2.dbf' size 5m uniform size 256k;
create tablespace zu3 datafile '/opt/oracle/oradata/zu3.dbf' size 5m autoallocate;
create tablespace zu4 datafile '/opt/oracle/oradata/zu4.dbf' size 5m uniform size 100k segment space management manual;
create tablespace zu5 datafile '/opt/oracle/oradata/zu5.dbf' size 5m extent management dictionary;
create tablespace zu5 datafile '/opt/oracle/oradata/zu5.dbf' size 5m uniform autoallocate;
select tablespace_name, initial_extent, next_extent, allocation_type, segment_space_management from dba_tablespaces where tablespace_name like 'ZU%' order by 1;
drop tablespace zu1 including contents and datafiles;
drop tablespace zu2 including contents and datafiles;
drop tablespace zu3 including contents and datafiles;
drop tablespace zu4 including contents and datafiles;
exit
