set define off tab off
host mkdir -p /tmp/xtp4 && printf '1,un\n2,deux\n' > /tmp/xtp4/a.csv
create directory zd as '/tmp/xtp4';
create table zx (id number, nom varchar2(20)) organization external (type oracle_loader default directory zd location ('a.csv'));
host printf '3,\351t\351\n' > /tmp/xtp4/l1.csv
alter table zx access parameters (records delimited by newline logfile 'c.log' characterset we8iso8859p1 fields terminated by ',') location ('l1.csv');
select id, length(nom), dump(nom, 16) from zx;
host sed 's/[0-9][0-9]:[0-9][0-9]:[0-9][0-9]/T/; s/$/$/' /tmp/xtp4/c.log
alter table zx access parameters (records delimited by newline nologfile characterset zorg fields terminated by ',');
select id, length(nom), dump(nom, 16) from zx;
alter table zx access parameters (records delimited by newline nologfile characterset 'WE8MSWIN1252' fields terminated by ',');
select id, dump(nom, 16) from zx;
create table zh (id number) organization external (type oracle_hive default directory zd);
select * from zh;
create table zb (id number) organization external (type oracle_bigdata default directory zd location ('a.csv'));
select * from zb;
create table zf (id number) organization external (type oracle_hdfs default directory zd location ('a.csv'));
select * from zf;
drop table zx;
drop table zh;
drop table zb;
drop table zf;
drop directory zd;
