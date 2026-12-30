set define off tab off lines 200 pages 100
create table zrb5 (id number primary key, v varchar2(200)) tablespace users;
insert into zrb5 select level, rpad('x',5,'y') from dual connect by level<=5000;
commit;
exec dbms_stats.gather_table_stats(user,'ZRB5')
select avg_row_len, blocks, (select max(count(*)) from zrb5 group by dbms_rowid.rowid_relative_fno(rowid), dbms_rowid.rowid_block_number(rowid)) fullest, (select blocks from user_segments where segment_name='ZRB5') segment, (select extents from user_segments where segment_name='ZRB5') extents from user_tables where table_name='ZRB5';
drop table zrb5 purge;
create table zrb20 (id number primary key, v varchar2(200)) tablespace users;
insert into zrb20 select level, rpad('x',20,'y') from dual connect by level<=5000;
commit;
exec dbms_stats.gather_table_stats(user,'ZRB20')
select avg_row_len, blocks, (select max(count(*)) from zrb20 group by dbms_rowid.rowid_relative_fno(rowid), dbms_rowid.rowid_block_number(rowid)) fullest, (select blocks from user_segments where segment_name='ZRB20') segment, (select extents from user_segments where segment_name='ZRB20') extents from user_tables where table_name='ZRB20';
drop table zrb20 purge;
create table zrb50 (id number primary key, v varchar2(200)) tablespace users;
insert into zrb50 select level, rpad('x',50,'y') from dual connect by level<=5000;
commit;
exec dbms_stats.gather_table_stats(user,'ZRB50')
select avg_row_len, blocks, (select max(count(*)) from zrb50 group by dbms_rowid.rowid_relative_fno(rowid), dbms_rowid.rowid_block_number(rowid)) fullest, (select blocks from user_segments where segment_name='ZRB50') segment, (select extents from user_segments where segment_name='ZRB50') extents from user_tables where table_name='ZRB50';
drop table zrb50 purge;
create table zrb90 (id number primary key, v varchar2(200)) tablespace users;
insert into zrb90 select level, rpad('x',90,'y') from dual connect by level<=5000;
commit;
exec dbms_stats.gather_table_stats(user,'ZRB90')
select avg_row_len, blocks, (select max(count(*)) from zrb90 group by dbms_rowid.rowid_relative_fno(rowid), dbms_rowid.rowid_block_number(rowid)) fullest, (select blocks from user_segments where segment_name='ZRB90') segment, (select extents from user_segments where segment_name='ZRB90') extents from user_tables where table_name='ZRB90';
drop table zrb90 purge;
