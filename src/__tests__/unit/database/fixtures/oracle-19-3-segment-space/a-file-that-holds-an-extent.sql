create tablespace zts datafile '/opt/oracle/oradata/zts1.dbf' size 5m;
create user zerr identified by "Zerr#2026x" quota unlimited on zts;
create table zerr.zt (id number) segment creation immediate tablespace zts;
alter tablespace zts add datafile '/opt/oracle/oradata/zts2.dbf' size 5m;
alter table zerr.zt allocate extent (datafile '/opt/oracle/oradata/zts2.dbf');
alter tablespace zts drop datafile '/opt/oracle/oradata/zts2.dbf';
alter table zerr.zt deallocate unused;
alter tablespace zts drop datafile '/opt/oracle/oradata/zts2.dbf';
drop user zerr cascade;
drop tablespace zts including contents and datafiles;
exit
