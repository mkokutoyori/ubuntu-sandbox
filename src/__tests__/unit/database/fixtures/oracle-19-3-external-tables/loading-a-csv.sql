set define off
set lines 170 pages 100 tab off
column directory_name format a14
column table_name format a12
column type_name format a14
column default_directory_name format a12
column location format a14
column access_parameters format a60
column reject_limit format a12
column property format a10
column inmemory format a8
host mkdir -p /tmp/xtd
host printf '1,alpha,2024-01-02\n2,beta,2024-02-03\nx,gamma,2024-03-04\n4,"del,ta",2024-04-05\n5,epsilon,bad\n' > /tmp/xtd/a.csv
host printf 'id;name\n10;dix\n11;onze\n' > /tmp/xtd/b.txt
create user zcu identified by "Zcu_12345" quota unlimited on users;
grant create session, create table to zcu;
create or replace directory zd as '/tmp/xtd';
grant read, write on directory zd to zcu;
connect zcu/Zcu_12345
create table e1 (id number, name varchar2(10), d date) organization external (type oracle_loader default directory zd access parameters (records delimited by newline fields terminated by ',' optionally enclosed by '"' missing field values are null (id, name, d date 'YYYY-MM-DD')) location ('a.csv')) reject limit unlimited;
select * from e1;
select count(*) from e1;
host LC_ALL=C ls -1 /tmp/xtd
host cat /tmp/xtd/*.bad
host sed -e 's/[0-9]*:[0-9]*:[0-9]*/T/g' /tmp/xtd/*.log | head -60
create table e2 (id number, name varchar2(10)) organization external (type oracle_loader default directory zd access parameters (records delimited by newline fields terminated by ',') location ('a.csv')) reject limit 0;
select * from e2;
alter table e2 reject limit 1;
select * from e2;
alter table e2 reject limit unlimited;
select * from e2;
create table e3 (id number, name varchar2(10)) organization external (type oracle_loader default directory zd access parameters (records delimited by newline skip 1 nologfile nobadfile fields terminated by ';') location (zd:'b.txt'));
select * from e3 order by id desc;
select sum(id) from e3 where name like '%ze';
insert into e3 values (1, 'a');
update e3 set id = 2;
delete from e3;
create index e3i on e3 (id);
alter table e3 add constraint e3p primary key (id);
truncate table e3;
alter table e3 location ('nofile.txt');
select * from e3;
alter table e3 location ('b.txt');
select count(*) from e3;
alter table e3 default directory nodir;
alter table e3 access parameters (records delimited by newline skip 2 nologfile fields terminated by ';');
select * from e3;
alter table e3 add (z varchar2(3));
select * from e3;
select table_name, type_name, default_directory_name, reject_limit, access_type, property from user_external_tables order by 1;
select access_parameters from user_external_tables where table_name = 'E3';
select * from user_external_locations order by 1;
select table_name, external, tablespace_name, pct_free, logging, num_rows from user_tables order by 1;
select segment_name from user_segments;
rename e3 to e33;
select * from e33;
drop table e33;
select object_name, original_name from user_recyclebin;
select count(*) from user_external_tables;
connect / as sysdba
drop user zcu cascade;
drop directory zd;
