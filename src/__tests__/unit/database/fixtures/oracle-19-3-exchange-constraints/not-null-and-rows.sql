set lines 140 pages 100 feedback off
create user zerr identified by "Zerr#2026x" quota unlimited on users;
prompt == partition p1 notnull on part; partition rows 0; table rows 0
create table zerr.zp (id number, n number, m number not null) partition by range (id) (partition p1 values less than (10));
create table zerr.zx (id number, n number, m number ) ;
commit;
alter table zerr.zp exchange partition p1 with table zerr.zx;
prompt . 
select 'p='||(select max(id) from zerr.zp)||' t='||(select max(id) from zerr.zx) r from dual;
drop table zerr.zp purge;
drop table zerr.zx purge;
prompt == partition p1 notnull on part; partition rows 0; table rows 1
create table zerr.zp (id number, n number, m number not null) partition by range (id) (partition p1 values less than (10));
create table zerr.zx (id number, n number, m number ) ;
insert into zerr.zx values (2,2,2);
commit;
alter table zerr.zp exchange partition p1 with table zerr.zx;
prompt . 
select 'p='||(select max(id) from zerr.zp)||' t='||(select max(id) from zerr.zx) r from dual;
drop table zerr.zp purge;
drop table zerr.zx purge;
prompt == partition p1 notnull on part; partition rows 0; table rows seg
create table zerr.zp (id number, n number, m number not null) partition by range (id) (partition p1 values less than (10));
create table zerr.zx (id number, n number, m number ) segment creation immediate;
commit;
alter table zerr.zp exchange partition p1 with table zerr.zx;
prompt . 
select 'p='||(select max(id) from zerr.zp)||' t='||(select max(id) from zerr.zx) r from dual;
drop table zerr.zp purge;
drop table zerr.zx purge;
prompt == partition p1 notnull on part; partition rows 1; table rows 0
create table zerr.zp (id number, n number, m number not null) partition by range (id) (partition p1 values less than (10));
create table zerr.zx (id number, n number, m number ) ;
insert into zerr.zp values (1,1,1);
commit;
alter table zerr.zp exchange partition p1 with table zerr.zx;
prompt . 
select 'p='||(select max(id) from zerr.zp)||' t='||(select max(id) from zerr.zx) r from dual;
drop table zerr.zp purge;
drop table zerr.zx purge;
prompt == partition p1 notnull on part; partition rows 1; table rows 1
create table zerr.zp (id number, n number, m number not null) partition by range (id) (partition p1 values less than (10));
create table zerr.zx (id number, n number, m number ) ;
insert into zerr.zp values (1,1,1);
insert into zerr.zx values (2,2,2);
commit;
alter table zerr.zp exchange partition p1 with table zerr.zx;
prompt . 
select 'p='||(select max(id) from zerr.zp)||' t='||(select max(id) from zerr.zx) r from dual;
drop table zerr.zp purge;
drop table zerr.zx purge;
prompt == partition p1 notnull on part; partition rows 1; table rows seg
create table zerr.zp (id number, n number, m number not null) partition by range (id) (partition p1 values less than (10));
create table zerr.zx (id number, n number, m number ) segment creation immediate;
insert into zerr.zp values (1,1,1);
commit;
alter table zerr.zp exchange partition p1 with table zerr.zx;
prompt . 
select 'p='||(select max(id) from zerr.zp)||' t='||(select max(id) from zerr.zx) r from dual;
drop table zerr.zp purge;
drop table zerr.zx purge;
prompt == partition p1 notnull on table; partition rows 0; table rows 0
create table zerr.zp (id number, n number, m number ) partition by range (id) (partition p1 values less than (10));
create table zerr.zx (id number, n number, m number not null) ;
commit;
alter table zerr.zp exchange partition p1 with table zerr.zx;
prompt . 
select 'p='||(select max(id) from zerr.zp)||' t='||(select max(id) from zerr.zx) r from dual;
drop table zerr.zp purge;
drop table zerr.zx purge;
prompt == partition p1 notnull on table; partition rows 0; table rows 1
create table zerr.zp (id number, n number, m number ) partition by range (id) (partition p1 values less than (10));
create table zerr.zx (id number, n number, m number not null) ;
insert into zerr.zx values (2,2,2);
commit;
alter table zerr.zp exchange partition p1 with table zerr.zx;
prompt . 
select 'p='||(select max(id) from zerr.zp)||' t='||(select max(id) from zerr.zx) r from dual;
drop table zerr.zp purge;
drop table zerr.zx purge;
prompt == partition p1 notnull on table; partition rows 0; table rows seg
create table zerr.zp (id number, n number, m number ) partition by range (id) (partition p1 values less than (10));
create table zerr.zx (id number, n number, m number not null) segment creation immediate;
commit;
alter table zerr.zp exchange partition p1 with table zerr.zx;
prompt . 
select 'p='||(select max(id) from zerr.zp)||' t='||(select max(id) from zerr.zx) r from dual;
drop table zerr.zp purge;
drop table zerr.zx purge;
prompt == partition p1 notnull on table; partition rows 1; table rows 0
create table zerr.zp (id number, n number, m number ) partition by range (id) (partition p1 values less than (10));
create table zerr.zx (id number, n number, m number not null) ;
insert into zerr.zp values (1,1,1);
commit;
alter table zerr.zp exchange partition p1 with table zerr.zx;
prompt . 
select 'p='||(select max(id) from zerr.zp)||' t='||(select max(id) from zerr.zx) r from dual;
drop table zerr.zp purge;
drop table zerr.zx purge;
prompt == partition p1 notnull on table; partition rows 1; table rows 1
create table zerr.zp (id number, n number, m number ) partition by range (id) (partition p1 values less than (10));
create table zerr.zx (id number, n number, m number not null) ;
insert into zerr.zp values (1,1,1);
insert into zerr.zx values (2,2,2);
commit;
alter table zerr.zp exchange partition p1 with table zerr.zx;
prompt . 
select 'p='||(select max(id) from zerr.zp)||' t='||(select max(id) from zerr.zx) r from dual;
drop table zerr.zp purge;
drop table zerr.zx purge;
prompt == partition p1 notnull on table; partition rows 1; table rows seg
create table zerr.zp (id number, n number, m number ) partition by range (id) (partition p1 values less than (10));
create table zerr.zx (id number, n number, m number not null) segment creation immediate;
insert into zerr.zp values (1,1,1);
commit;
alter table zerr.zp exchange partition p1 with table zerr.zx;
prompt . 
select 'p='||(select max(id) from zerr.zp)||' t='||(select max(id) from zerr.zx) r from dual;
drop table zerr.zp purge;
drop table zerr.zx purge;
prompt == subpartition s1 notnull on part; partition rows 0; table rows 0
create table zerr.zp (id number, n number, m number not null) partition by range (id) subpartition by range (n) (partition p1 values less than (10) (subpartition s1 values less than (10)));
create table zerr.zx (id number, n number, m number ) ;
commit;
alter table zerr.zp exchange subpartition s1 with table zerr.zx;
prompt . 
select 'p='||(select max(id) from zerr.zp)||' t='||(select max(id) from zerr.zx) r from dual;
drop table zerr.zp purge;
drop table zerr.zx purge;
prompt == subpartition s1 notnull on part; partition rows 0; table rows 1
create table zerr.zp (id number, n number, m number not null) partition by range (id) subpartition by range (n) (partition p1 values less than (10) (subpartition s1 values less than (10)));
create table zerr.zx (id number, n number, m number ) ;
insert into zerr.zx values (2,2,2);
commit;
alter table zerr.zp exchange subpartition s1 with table zerr.zx;
prompt . 
select 'p='||(select max(id) from zerr.zp)||' t='||(select max(id) from zerr.zx) r from dual;
drop table zerr.zp purge;
drop table zerr.zx purge;
prompt == subpartition s1 notnull on part; partition rows 0; table rows seg
create table zerr.zp (id number, n number, m number not null) partition by range (id) subpartition by range (n) (partition p1 values less than (10) (subpartition s1 values less than (10)));
create table zerr.zx (id number, n number, m number ) segment creation immediate;
commit;
alter table zerr.zp exchange subpartition s1 with table zerr.zx;
prompt . 
select 'p='||(select max(id) from zerr.zp)||' t='||(select max(id) from zerr.zx) r from dual;
drop table zerr.zp purge;
drop table zerr.zx purge;
prompt == subpartition s1 notnull on part; partition rows 1; table rows 0
create table zerr.zp (id number, n number, m number not null) partition by range (id) subpartition by range (n) (partition p1 values less than (10) (subpartition s1 values less than (10)));
create table zerr.zx (id number, n number, m number ) ;
insert into zerr.zp values (1,1,1);
commit;
alter table zerr.zp exchange subpartition s1 with table zerr.zx;
prompt . 
select 'p='||(select max(id) from zerr.zp)||' t='||(select max(id) from zerr.zx) r from dual;
drop table zerr.zp purge;
drop table zerr.zx purge;
prompt == subpartition s1 notnull on part; partition rows 1; table rows 1
create table zerr.zp (id number, n number, m number not null) partition by range (id) subpartition by range (n) (partition p1 values less than (10) (subpartition s1 values less than (10)));
create table zerr.zx (id number, n number, m number ) ;
insert into zerr.zp values (1,1,1);
insert into zerr.zx values (2,2,2);
commit;
alter table zerr.zp exchange subpartition s1 with table zerr.zx;
prompt . 
select 'p='||(select max(id) from zerr.zp)||' t='||(select max(id) from zerr.zx) r from dual;
drop table zerr.zp purge;
drop table zerr.zx purge;
prompt == subpartition s1 notnull on part; partition rows 1; table rows seg
create table zerr.zp (id number, n number, m number not null) partition by range (id) subpartition by range (n) (partition p1 values less than (10) (subpartition s1 values less than (10)));
create table zerr.zx (id number, n number, m number ) segment creation immediate;
insert into zerr.zp values (1,1,1);
commit;
alter table zerr.zp exchange subpartition s1 with table zerr.zx;
prompt . 
select 'p='||(select max(id) from zerr.zp)||' t='||(select max(id) from zerr.zx) r from dual;
drop table zerr.zp purge;
drop table zerr.zx purge;
prompt == subpartition s1 notnull on table; partition rows 0; table rows 0
create table zerr.zp (id number, n number, m number ) partition by range (id) subpartition by range (n) (partition p1 values less than (10) (subpartition s1 values less than (10)));
create table zerr.zx (id number, n number, m number not null) ;
commit;
alter table zerr.zp exchange subpartition s1 with table zerr.zx;
prompt . 
select 'p='||(select max(id) from zerr.zp)||' t='||(select max(id) from zerr.zx) r from dual;
drop table zerr.zp purge;
drop table zerr.zx purge;
prompt == subpartition s1 notnull on table; partition rows 0; table rows 1
create table zerr.zp (id number, n number, m number ) partition by range (id) subpartition by range (n) (partition p1 values less than (10) (subpartition s1 values less than (10)));
create table zerr.zx (id number, n number, m number not null) ;
insert into zerr.zx values (2,2,2);
commit;
alter table zerr.zp exchange subpartition s1 with table zerr.zx;
prompt . 
select 'p='||(select max(id) from zerr.zp)||' t='||(select max(id) from zerr.zx) r from dual;
drop table zerr.zp purge;
drop table zerr.zx purge;
prompt == subpartition s1 notnull on table; partition rows 0; table rows seg
create table zerr.zp (id number, n number, m number ) partition by range (id) subpartition by range (n) (partition p1 values less than (10) (subpartition s1 values less than (10)));
create table zerr.zx (id number, n number, m number not null) segment creation immediate;
commit;
alter table zerr.zp exchange subpartition s1 with table zerr.zx;
prompt . 
select 'p='||(select max(id) from zerr.zp)||' t='||(select max(id) from zerr.zx) r from dual;
drop table zerr.zp purge;
drop table zerr.zx purge;
prompt == subpartition s1 notnull on table; partition rows 1; table rows 0
create table zerr.zp (id number, n number, m number ) partition by range (id) subpartition by range (n) (partition p1 values less than (10) (subpartition s1 values less than (10)));
create table zerr.zx (id number, n number, m number not null) ;
insert into zerr.zp values (1,1,1);
commit;
alter table zerr.zp exchange subpartition s1 with table zerr.zx;
prompt . 
select 'p='||(select max(id) from zerr.zp)||' t='||(select max(id) from zerr.zx) r from dual;
drop table zerr.zp purge;
drop table zerr.zx purge;
prompt == subpartition s1 notnull on table; partition rows 1; table rows 1
create table zerr.zp (id number, n number, m number ) partition by range (id) subpartition by range (n) (partition p1 values less than (10) (subpartition s1 values less than (10)));
create table zerr.zx (id number, n number, m number not null) ;
insert into zerr.zp values (1,1,1);
insert into zerr.zx values (2,2,2);
commit;
alter table zerr.zp exchange subpartition s1 with table zerr.zx;
prompt . 
select 'p='||(select max(id) from zerr.zp)||' t='||(select max(id) from zerr.zx) r from dual;
drop table zerr.zp purge;
drop table zerr.zx purge;
prompt == subpartition s1 notnull on table; partition rows 1; table rows seg
create table zerr.zp (id number, n number, m number ) partition by range (id) subpartition by range (n) (partition p1 values less than (10) (subpartition s1 values less than (10)));
create table zerr.zx (id number, n number, m number not null) segment creation immediate;
insert into zerr.zp values (1,1,1);
commit;
alter table zerr.zp exchange subpartition s1 with table zerr.zx;
prompt . 
select 'p='||(select max(id) from zerr.zp)||' t='||(select max(id) from zerr.zx) r from dual;
drop table zerr.zp purge;
drop table zerr.zx purge;
drop user zerr cascade;
exit
