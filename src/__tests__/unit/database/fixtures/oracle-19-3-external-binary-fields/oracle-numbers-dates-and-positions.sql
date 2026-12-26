set define off tab off null ~
host mkdir -p /tmp/bfb && cd /tmp/bfb && printf '\302\002\030' > n.dat && printf '\170\170\004\005\013\014\015' > dt.dat && printf '\003\302\002\030' > nc.dat && printf '\302\002\030\000\000\000\000\000\000\000\000\000\000\000\000\000\000\000\000\000\000\000' > n22.dat && printf '\003\302\002\030\000\000\000\000\000\000\000\000\000\000\000\000\000\000\000\000\000\000' > nc22.dat && od -An -tx1 nc22.dat
create directory zd as '/tmp/bfb';
create table zn (a number) organization external (type oracle_loader default directory zd access parameters (records fixed 22 logfile 'a.log' nobadfile fields (a oracle_number)) location ('n22.dat')) reject limit unlimited;
select * from zn;
alter table zn access parameters (records fixed 22 logfile 'b.log' nobadfile fields (a oracle_number counted)) location ('nc22.dat');
select * from zn;
host tail -5 /tmp/bfb/b.log
alter table zn access parameters (records fixed 4 logfile 'c.log' nobadfile fields (a oracle_number counted)) location ('nc.dat');
select * from zn;
host tail -5 /tmp/bfb/c.log
alter table zn access parameters (records fixed 3 logfile 'd.log' nobadfile fields (a oracle_number)) location ('n.dat');
select * from zn;
host tail -5 /tmp/bfb/d.log
alter table zn access parameters (records fixed 3 logfile 'e.log' nobadfile fields (a oracle_number(3))) location ('n.dat');
select * from zn;
create table zd1 (d date) organization external (type oracle_loader default directory zd access parameters (records fixed 7 logfile 'f.log' nobadfile fields (d oracle_date)) location ('dt.dat')) reject limit unlimited;
select to_char(d,'YYYY-MM-DD HH24:MI:SS') from zd1;
create table zv (d varchar2(40)) organization external (type oracle_loader default directory zd access parameters (records fixed 7 nologfile nobadfile fields (d oracle_date)) location ('dt.dat')) reject limit unlimited;
select d from zv;
alter table zv access parameters (records fixed 7 nologfile nobadfile fields (d zoned(3))) ;
select d from zv;
host cat /tmp/bfb/z.log
alter table zv access parameters (records fixed 7 logfile 'g.log' nobadfile fields (d decimal(5))) ;
select d from zv;
host tail -4 /tmp/bfb/g.log
alter table zv access parameters (records fixed 7 logfile 'h.log' nobadfile fields (d position(2:3) raw)) ;
select d from zv;
alter table zv access parameters (records fixed 7 logfile 'i.log' nobadfile fields (d position(1:3) raw)) ;
select d from zv;
alter table zv access parameters (records fixed 7 logfile 'j.log' nobadfile fields (d position(1:3) raw(2))) ;
select d from zv;
host tail -4 /tmp/bfb/j.log
alter table zv access parameters (records fixed 7 logfile 'k.log' nobadfile fields (d position(1:3) integer)) ;
select d from zv;
host tail -4 /tmp/bfb/k.log
alter table zv access parameters (records fixed 7 logfile 'l.log' nobadfile fields (d position(2) integer(2))) ;
select d from zv;
host tail -4 /tmp/bfb/l.log
alter table zv access parameters (records fixed 7 logfile 'm.log' nobadfile fields (d position(*+2) integer(2))) ;
select d from zv;
host tail -4 /tmp/bfb/m.log
alter table zv access parameters (records fixed 7 logfile 'n.log' nobadfile fields (d varcharc(3,20))) ;
select d from zv;
host tail -8 /tmp/bfb/n.log
alter table zv access parameters (records fixed 7 logfile 'o.log' nobadfile fields (d varchar(1,20))) ;
select d from zv;
host tail -8 /tmp/bfb/o.log
alter table zv access parameters (records fixed 7 logfile 'p.log' nobadfile fields (d varchar(3,20))) ;
select d from zv;
alter table zv access parameters (records fixed 7 logfile 'q.log' nobadfile fields (d float)) ;
select d from zv;
alter table zv access parameters (records fixed 7 logfile 'r.log' nobadfile fields (d position(1:3) char(2))) ;
select d from zv;
drop table zn;
drop table zd1;
drop table zv;
drop directory zd;
