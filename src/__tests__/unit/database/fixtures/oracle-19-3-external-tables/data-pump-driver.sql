set define off
set lines 170 pages 100 tab off define off
host mkdir -p /tmp/xtd7; printf '1,alpha\n2\n' > /tmp/xtd7/a.csv; printf '3,c\n4\n5,x\n6,x\n' > /tmp/xtd7/b.csv
create or replace directory zd as '/tmp/xtd7';
create table h1 (id number, name varchar2(10)) organization external (type oracle_loader default directory zd access parameters (records delimited by newline logfile 'h1.log' badfile 'h1.bad' fields terminated by ',') location ('a.csv', 'b.csv')) reject limit unlimited;
select * from h1;
host cat -A /tmp/xtd7/h1.log | sed 's/[0-9]*:[0-9]*:[0-9]*/T/g'
alter table h1 reject limit 1 location ('b.csv');
host mv /tmp/xtd7/h1.log /tmp/xtd7/h1.old
select * from h1;
host tail -5 /tmp/xtd7/h1.log
host cat /tmp/xtd7/h1.bad
drop table h1;
drop directory zd;
