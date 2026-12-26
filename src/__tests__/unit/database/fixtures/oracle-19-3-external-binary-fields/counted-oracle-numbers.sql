set define off tab off null ~
host mkdir -p /tmp/bfd && cd /tmp/bfd && printf '\003\302\002\030AB' > n.dat && printf '\005\302\002\030AB' > n5.dat && printf '\036\302\002\030AB' > n30.dat
create directory zd as '/tmp/bfd';
create table zv (d number, e varchar2(10)) organization external (type oracle_loader default directory zd access parameters (records fixed 6 logfile 'a.log' nobadfile fields (d oracle_number counted, e char(2))) location ('n.dat')) reject limit unlimited;
select d, e from zv;
host tail -6 /tmp/bfd/a.log
alter table zv access parameters (records fixed 6 logfile 'b.log' nobadfile fields missing field values are null (d oracle_number counted, e char(2))) location ('n5.dat');
select e from zv;
host tail -3 /tmp/bfd/b.log
alter table zv access parameters (records fixed 6 logfile 'c.log' nobadfile fields (d oracle_number counted, e char(2))) location ('n30.dat');
select e from zv;
host tail -4 /tmp/bfd/c.log
alter table zv access parameters (records fixed 6 logfile 'd.log' nobadfile fields (d position(1:2) oracle_number counted, e char(2))) location ('n.dat');
select e from zv;
host tail -6 /tmp/bfd/d.log
drop table zv;
drop directory zd;
