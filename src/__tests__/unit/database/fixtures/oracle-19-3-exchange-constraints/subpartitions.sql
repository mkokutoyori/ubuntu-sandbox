set lines 140 pages 100
create user zerr identified by "Zerr#2026x" quota unlimited on users;
prompt == subpartition
create table zerr.zs (id number, n number) partition by range (id) subpartition by hash (n) (partition p1 values less than (10) (subpartition s1, subpartition s2), partition p2 values less than (20) (subpartition s3));
create table zerr.zx (id number, n number);
insert into zerr.zs select 1, level from dual connect by level < 9;
insert into zerr.zs values (11, 1);
insert into zerr.zx values (12, 5);
commit;
alter table zerr.zs exchange subpartition s3 with table zerr.zx;
select * from zerr.zs partition (p2);
select * from zerr.zx;
alter table zerr.zs exchange subpartition s1 with table zerr.zx;
alter table zerr.zs exchange subpartition nosuch with table zerr.zx;
alter table zerr.zs exchange partition p2 with table zerr.zx;
alter table zerr.zs exchange partition p1 with table zerr.zx;
alter table zerr.zs exchange subpartition s3 with table zerr.nosuch;
alter table zerr.zs exchange subpartition for (12, 5) with table zerr.zx;
alter table zerr.zs exchange subpartition s3 with table zerr.zx including indexes with validation;
alter table zerr.zs exchange subpartition s3 with table zerr.zx update indexes;
alter table zerr.zs exchange subpartition s3 with table zerr.zs;
create index zerr.zsi on zerr.zs (n) local;
alter table zerr.zs exchange subpartition s3 with table zerr.zx including indexes;
alter table zerr.zs exchange subpartition s3 with table zerr.zx;
select subpartition_name, status from dba_ind_subpartitions where index_name = 'ZSI' order by 1;
create index zerr.zxi on zerr.zx (n);
alter table zerr.zs exchange subpartition s3 with table zerr.zx including indexes;
select subpartition_name, status from dba_ind_subpartitions where index_name = 'ZSI' order by 1;
select index_name, status from dba_indexes where index_name = 'ZXI';
create table zerr.zy (id number, n number) partition by hash (n) (partition h1, partition h2);
alter table zerr.zy exchange subpartition s1 with table zerr.zx;
insert into zerr.zy values (4, 4);
drop user zerr cascade;
exit
