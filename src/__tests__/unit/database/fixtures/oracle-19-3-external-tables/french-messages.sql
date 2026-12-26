set define off
host mkdir -p /tmp/xtd8 && printf '1,un\nx,deux\n' > /tmp/xtd8/a.csv
create directory zd as '/tmp/xtd8';
create table zxf (id number, nom varchar2(10)) organization external (type oracle_loader default directory zd access parameters (records delimited by newline fields terminated by ',') location ('a.csv')) reject limit 0;
alter session set nls_language=french;
select * from zxf;
alter table zxf access parameters (records delimited by newline fields finished by ',');
select * from zxf;
alter table zxf access parameters (records delimited by newline fields terminated by ',') location ('absent.csv');
select * from zxf;
insert into zxf values (1,'a');
truncate table zxf;
select * from zxf for update;
create global temporary table zxt (id number) organization external (default directory zd location ('a.csv'));
drop table zxf;
alter session set nls_language=american;
drop directory zd;
