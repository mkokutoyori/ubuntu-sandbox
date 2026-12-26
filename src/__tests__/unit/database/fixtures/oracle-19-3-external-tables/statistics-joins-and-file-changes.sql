set define off tab off
host mkdir -p /tmp/xtdb && printf '1,un\n2,deux\n' > /tmp/xtdb/a.csv
create directory zd as '/tmp/xtdb';
create table zxa (id number, nom varchar2(10)) organization external (type oracle_loader default directory zd access parameters (records delimited by newline nologfile fields terminated by ',') location ('a.csv')) reject limit 0;
create table zxb organization external (type oracle_datapump default directory zd access parameters (logfile 'b.log') location ('b.dmp')) as select id, nom from zxa;
create table zxc organization external (type oracle_datapump default directory zd access parameters (logfile 'c.log') location ('b.dmp')) as select id, nom from zxa;
host sed 's/$/$/' /tmp/xtdb/c.log
begin dbms_stats.gather_table_stats(user, 'ZXA'); end;
/
select num_rows, blocks, avg_row_len, sample_size from user_tables where table_name = 'ZXA';
select column_name, num_distinct, num_nulls, avg_col_len, histogram from user_tab_col_statistics where table_name = 'ZXA' order by 1;
explain plan for select * from zxa;
select plan_table_output from table(dbms_xplan.display(null, null, 'basic +rows +cost +bytes'));
analyze table zxa compute statistics;
insert into zxa select * from zxa;
create view zxv as select * from zxa where id = 1;
select * from zxv;
select a.nom, b.nom from zxa a join zxb b on a.id = b.id order by 1;
select segment_name from user_segments where segment_name like 'ZX%';
select object_name, object_type, status from user_objects where object_name like 'ZX%' order by 1;
host mv /tmp/xtdb/a.csv /tmp/xtdb/z.csv
select count(*) from zxa;
alter table zxa location ('z.csv');
select count(*) from zxa;
host printf '3,trois\n' >> /tmp/xtdb/z.csv
select max(nom) from zxa;
alter table zxa rename to zxd;
select count(*) from zxd;
drop view zxv;
drop table zxd;
drop table zxb;
select count(*) from user_recyclebin where original_name like 'ZX%';
host LC_ALL=C ls -1 /tmp/xtdb
drop directory zd;
