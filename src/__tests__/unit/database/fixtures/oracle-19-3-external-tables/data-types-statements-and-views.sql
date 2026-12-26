set define off
set lines 170 pages 100 tab off
host mkdir -p /tmp/xtd2
host printf '1,alpha\n2,beta\n\n3\n4,a much too long name,zz\n,\n' > /tmp/xtd2/a.csv
host printf '001alpha 20240102\n002beta  20240203\n003c\n' > /tmp/xtd2/f.txt
create user zcu identified by "Zcu_12345" quota unlimited on users;
grant create session, create table to zcu;
create or replace directory zd as '/tmp/xtd2';
create or replace directory zr as '/tmp/xtd2';
grant read, write on directory zd to zcu;
grant read on directory zr to zcu;
connect zcu/Zcu_12345
create table a1 (id number, name varchar2(10)) organization external (type oracle_loader default directory zd access parameters (records delimited by newline nologfile nobadfile fields terminated by ',') location ('a.csv')) reject limit unlimited;
select * from a1;
alter table a1 access parameters (records delimited by newline nologfile nobadfile fields terminated by ',' missing field values are null);
select * from a1;
alter table a1 access parameters (records delimited by newline nologfile nobadfile fields terminated by ',' missing field values are null reject rows with all null fields);
select * from a1;
alter table a1 access parameters (records delimited by newline nologfile nobadfile fields csv without embedded missing field values are null);
select * from a1;
alter table a1 access parameters (records delimited by newline nologfile nobadfile load when (id != '1') fields terminated by ',' missing field values are null);
select * from a1;
alter table a1 access parameters (nologfile nobadfile);
select * from a1;
alter table a1 access parameters (records delimited by newline nologfile nobadfile fields terminated by ',' missing field values are null (name char(20), id));
select * from a1;
alter table a1 access parameters (records delimited by newline nologfile nobadfile fields terminated by ',' missing field values are null (name char(20), zorg));
select * from a1;
alter table a1 access parameters (records zorg by newline);
select * from a1;
alter table a1 access parameters (fields terminated ',');
select * from a1;
create table a2 (id number, name varchar2(10)) organization external (type oracle_loader default directory zd location ('a.csv')) reject limit unlimited;
select * from a2;
create table a3 (id number, name varchar2(6), d date) organization external (type oracle_loader default directory zd access parameters (records delimited by newline nologfile nobadfile fields missing field values are null (id position(1:3) char(3), name position(4:9) char(6), d position(10:17) char(8) date_format date mask "yyyymmdd")) location ('f.txt')) reject limit unlimited;
select * from a3;
create table a4 (id number, name varchar2(10)) organization external (type oracle_loader default directory zr access parameters (records delimited by newline fields terminated by ',') location ('a.csv')) reject limit unlimited;
select * from a4;
alter table a4 access parameters (records delimited by newline nologfile fields terminated by ',');
select * from a4;
alter table a4 access parameters (records delimited by newline nologfile nobadfile fields terminated by ',');
select count(*) from a4;
create table a5 (id number, name varchar2(10)) organization external (type oracle_loader default directory zd access parameters (records delimited by newline nologfile nobadfile fields terminated by ',') location ('a.csv', zr:'a.csv')) reject limit 1;
select * from a5;
create table a6 (id number constraint a6p primary key) organization external (type oracle_loader default directory zd location ('a.csv'));
create table a6 (id number not null, c clob) organization external (type oracle_loader default directory zd location ('a.csv'));
create table a7 (id number) organization external (type oracle_loader default directory zd location ('a.csv')) reject limit -1;
create table a7 (id number) organization external (default directory zd location ('a.csv')) reject limit zorg;
create table a7 (id number) organization external (default directory zd location ('a.csv')) tablespace users;
create table a7 (id number) organization external (zorg directory zd location ('a.csv'));
create table a7 (id number) organization external (type oracle_loader default directory zd location (a.csv));
create table a7 (id number) organization external (type oracle_loader default directory zd location ('a.csv'));
alter table a7 zorg;
alter table a7 modify id number(3);
alter table a7 drop column id;
analyze table a7 compute statistics;
exec dbms_stats.gather_table_stats(user, 'A1')
create materialized view log on a7;
create table a8 as select * from a1 where id is not null;
select count(*) from a8;
alter table a8 reject limit 3;
alter table a8 location ('z');
grant select on a1 to system;
connect / as sysdba
select count(*) from zcu.a1;
drop user zcu cascade;
drop directory zd;
drop directory zr;
host LC_ALL=C ls -1 /tmp/xtd2 | sed 's/_[0-9]*\./_n./'
