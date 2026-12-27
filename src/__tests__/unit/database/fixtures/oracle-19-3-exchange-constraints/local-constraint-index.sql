set lines 140 pages 100
col index_name format a12
create user zerr identified by "Zerr#2026x" quota unlimited on users;
create table zerr.zp (id number, n number) partition by range (id) (partition p1 values less than (10), partition p2 values less than (20));
create table zerr.zt (id number, n number);
alter table zerr.zp add constraint a1 primary key (n) using index local;
alter table zerr.zp add constraint a1 primary key (id) using index local;
select index_name, partitioned, uniqueness, status from dba_indexes where owner = 'ZERR';
select partition_name, status from dba_ind_partitions where index_owner = 'ZERR' order by 1;
alter table zerr.zp add constraint a2 unique (id, n) using index local tablespace users;
alter table zerr.zt add constraint b1 primary key (n) using index local;
create table zerr.zq (id number, n number, constraint q1 unique (id) using index local) partition by range (id) (partition p1 values less than (10));
create table zerr.zr (id number, n number, constraint r1 unique (n) using index local) partition by range (id) (partition p1 values less than (10));
select index_name, partitioned, uniqueness, status from dba_indexes where owner = 'ZERR' order by 1;
alter table zerr.zp disable constraint a1;
alter table zerr.zp enable constraint a1;
select index_name, partitioned, uniqueness, status from dba_indexes where owner = 'ZERR' order by 1;
drop user zerr cascade;
exit
