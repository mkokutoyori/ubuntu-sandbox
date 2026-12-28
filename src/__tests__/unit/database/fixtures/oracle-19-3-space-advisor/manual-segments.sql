set lines 150 pages 50 tab off feedback off serveroutput on
create table zmsa (a number, z varchar2(10));
insert into zmsa select level,'b' from dual connect by level <= 50;
create table zmsb as select level a, 'b' z from dual connect by level <= 50;
create table zmsc (a number, z varchar2(500));
insert into zmsc select level, rpad('x',500,'x') from dual connect by level <= 60;
create table zmsd (a number, z varchar2(500));
insert into zmsd select level, rpad('x',500,'x') from dual connect by level <= 1000;
create table zmse as select level a, rpad('x',500,'x') z from dual connect by level <= 1000;
create table zmsf (a number, z varchar2(500));
insert into zmsf select level, rpad('x',500,'x') from dual connect by level <= 140;
create table zmsg (a number);
exec for t in (select table_name n from user_tables where table_name like 'ZMS_') loop dbms_stats.gather_table_stats(user,t.n); end loop;
col table_name for a10
col segment_name for a10
select table_name, blocks, empty_blocks, num_rows, avg_row_len from user_tables where table_name like 'ZMS_' order by 1;
select segment_name, blocks, extents from user_segments where segment_name like 'ZMS_' order by 1;
declare f number; tb number; tby number; ub number; uby number; lf number; lb number; lu number; begin
for t in (select table_name n from user_tables where table_name like 'ZMS_' order by 1) loop
dbms_space.free_blocks(user, t.n, 'TABLE', 0, f);
dbms_space.unused_space(user, t.n, 'TABLE', tb, tby, ub, uby, lf, lb, lu);
dbms_output.put_line(t.n||' free '||f||' total '||tb||' unused '||ub||' last '||lu);
end loop; end;
/
delete from zmsd where mod(a,2) = 0;
delete from zmse;
commit;
declare f number; begin
dbms_space.free_blocks(user, 'ZMSD', 'TABLE', 0, f); dbms_output.put_line(f);
dbms_space.free_blocks(user, 'ZMSE', 'TABLE', 0, f); dbms_output.put_line(f);
dbms_space.free_blocks(user, 'ZMSE', 'TABLE', 0, f, 3); dbms_output.put_line(f);
end;
/
declare n number; begin dbms_space.space_usage(user,'ZMSA','TABLE',n,n,n,n,n,n,n,n,n,n,n,n); end;
/
declare f number; begin dbms_space.free_blocks(user, 'ZMSE', 'TABLE', 1, f); dbms_output.put_line(f); end;
/
exec for t in (select table_name n from user_tables where table_name like 'ZMS_') loop execute immediate 'drop table '||t.n; end loop;
