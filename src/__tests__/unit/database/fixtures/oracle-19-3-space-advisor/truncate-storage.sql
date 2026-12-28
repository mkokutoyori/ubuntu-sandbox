set lines 150 pages 50 tab off
create user zmv identified by "Zmv#2026x" quota unlimited on users;
grant create session, create table to zmv;
connect zmv/"Zmv#2026x"
col segment_name for a12
col table_name for a12
col index_name for a12
create table zt (a number constraint zpk primary key, b varchar2(10));
create index zti on zt(b);
insert into zt values (1,'x');
commit;
select segment_name, segment_type, blocks from user_segments order by 1;
truncate table zt drop storage;
select segment_name, segment_type, blocks from user_segments order by 1;
select table_name, segment_created from user_tables;
truncate table zt drop all storage;
select segment_name, segment_type, blocks from user_segments order by 1;
select table_name, segment_created from user_tables;
select index_name, segment_created from user_indexes order by 1;
truncate table zt drop all;
truncate table zt all storage;
truncate table zt reuse all storage;
truncate table zt drop storage reuse storage;
truncate table zt drop storage zorglub;
insert into zt values (1,'x');
select segment_name, segment_type, blocks from user_segments order by 1;
connect / as sysdba
drop user zmv cascade;
