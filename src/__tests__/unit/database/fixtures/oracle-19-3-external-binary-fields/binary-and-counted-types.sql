set define off tab off null ~
host mkdir -p /tmp/bff && cd /tmp/bff && printf '\000\005abc\000\002de' > be.dat && printf 'AB\001\002CD\003\004' > r.dat && printf '\001\000\000\000\376\377\377\377' > i.dat && printf '\001\000\377\377\200\000\000\001' > s.dat && printf '\000\000\300?\000\000\000\300' > f.dat && printf '\000\000\000\000\000\000\370?\000\000\000\000\000\000\004\300' > d.dat && printf '\005\000hello\n\002\000yo\n\000\000\n' > w.dat && printf '005hello\n002yo\n000\n' > c.dat && printf 'un,deux,trois\nquatre,5\n' > t.dat && printf '\022\064\234\001\000\134' > p.dat && printf '12L34M' > z.dat && printf '\002\000AB\003\000CDE' > v.dat && printf '\000\000\200?\000\000\000@' > bf.dat && printf '\077\200\000\000\100\000\000\000' > bg.dat
create directory zd as '/tmp/bff';
create table zn (a number, b number) organization external (type oracle_loader default directory zd access parameters (records fixed 8 nologfile nobadfile fields (a integer(4), b integer(4))) location ('i.dat')) reject limit unlimited;
create table zt (a varchar2(40), b varchar2(40)) organization external (type oracle_loader default directory zd access parameters (records fixed 8 nologfile nobadfile fields (a char(4), b char(4))) location ('i.dat')) reject limit unlimited;
create table zr (a raw(20), b raw(20)) organization external (type oracle_loader default directory zd access parameters (records fixed 8 nologfile nobadfile fields (a char(4), b char(4))) location ('i.dat')) reject limit unlimited;
prompt ## 1 fields (a integer(4), b integer(4))
alter table zn access parameters (records fixed 8 logfile 'l1.log' nobadfile fields (a integer(4), b integer(4))) location ('i.dat');
select * from zn;
host sed -n '/^Field Def/,$p' /tmp/bff/l1.log
prompt ## 2 fields (a unsigned integer(4), b unsigned integer(4))
alter table zn access parameters (records fixed 8 logfile 'l2.log' nobadfile fields (a unsigned integer(4), b unsigned integer(4))) location ('i.dat');
select * from zn;
host sed -n '/^Field Def/,$p' /tmp/bff/l2.log
prompt ## 3 fields (a integer, b integer)
alter table zn access parameters (records fixed 8 logfile 'l3.log' nobadfile fields (a integer, b integer)) location ('i.dat');
select * from zn;
host sed -n '/^Field Def/,$p' /tmp/bff/l3.log
prompt ## 4 fields (a integer(8), b position(1:2) integer(2))
alter table zn access parameters (records fixed 8 logfile 'l4.log' nobadfile fields (a integer(8), b position(1:2) integer(2))) location ('i.dat');
select * from zn;
host sed -n '/^Field Def/,$p' /tmp/bff/l4.log
prompt ## 5 fields (a integer(2), b integer(1))
alter table zn access parameters (records fixed 8 logfile 'l5.log' nobadfile fields (a integer(2), b integer(1))) location ('s.dat');
select * from zn;
host sed -n '/^Field Def/,$p' /tmp/bff/l5.log
prompt ## 6 fields (a unsigned integer(2), b unsigned integer(1))
alter table zn access parameters (records fixed 8 logfile 'l6.log' nobadfile fields (a unsigned integer(2), b unsigned integer(1))) location ('s.dat');
select * from zn;
host sed -n '/^Field Def/,$p' /tmp/bff/l6.log
prompt ## 7 fields (a integer(4), b unsigned integer(4))
alter table zn access parameters (records fixed 8 data is big endian logfile 'l7.log' nobadfile fields (a integer(4), b unsigned integer(4))) location ('s.dat');
select * from zn;
host sed -n '/^Field Def/,$p' /tmp/bff/l7.log
prompt ## 8 fields (a integer(4), b integer(4))
alter table zn access parameters (records fixed 8 data is little endian logfile 'l8.log' nobadfile fields (a integer(4), b integer(4))) location ('i.dat');
select * from zn;
host sed -n '/^Field Def/,$p' /tmp/bff/l8.log
prompt ## 9 fields (a integer(3), b integer(4))
alter table zn access parameters (records fixed 8 logfile 'l9.log' nobadfile fields (a integer(3), b integer(4))) location ('i.dat');
select * from zn;
host sed -n '/^Field Def/,$p' /tmp/bff/l9.log
prompt ## 10 fields (a float, b binary_float)
alter table zn access parameters (records fixed 8 logfile 'l10.log' nobadfile fields (a float, b binary_float)) location ('f.dat');
select * from zn;
host sed -n '/^Field Def/,$p' /tmp/bff/l10.log
prompt ## 11 fields (a float(4), b float(4))
alter table zn access parameters (records fixed 8 logfile 'l11.log' nobadfile fields (a float(4), b float(4))) location ('f.dat');
select * from zn;
host sed -n '/^Field Def/,$p' /tmp/bff/l11.log
prompt ## 12 fields (a float, b binary_float)
alter table zn access parameters (records fixed 8 data is big endian logfile 'l12.log' nobadfile fields (a float, b binary_float)) location ('bg.dat');
select * from zn;
host sed -n '/^Field Def/,$p' /tmp/bff/l12.log
prompt ## 13 fields (a double, b position(1:8) binary_double)
alter table zn access parameters (records fixed 8 logfile 'l13.log' nobadfile fields (a double, b position(1:8) binary_double)) location ('d.dat');
select * from zn;
host sed -n '/^Field Def/,$p' /tmp/bff/l13.log
prompt ## 14 fields (a decimal(5,2), b position(1:3) decimal(5))
alter table zn access parameters (records fixed 3 logfile 'l14.log' nobadfile fields (a decimal(5,2), b position(1:3) decimal(5))) location ('p.dat');
select * from zn;
host sed -n '/^Field Def/,$p' /tmp/bff/l14.log
prompt ## 15 fields (a zoned(3,1), b position(1:3) zoned(3))
alter table zn access parameters (records fixed 3 logfile 'l15.log' nobadfile fields (a zoned(3,1), b position(1:3) zoned(3))) location ('z.dat');
select * from zn;
host sed -n '/^Field Def/,$p' /tmp/bff/l15.log
prompt ## 16 fields (a oracle_number, b integer(4))
alter table zn access parameters (records fixed 8 logfile 'l16.log' nobadfile fields (a oracle_number, b integer(4))) location ('i.dat');
select * from zn;
host sed -n '/^Field Def/,$p' /tmp/bff/l16.log
prompt ## 18 fields missing field values are null (a varchar(2,20), b char(2))
alter table zt access parameters (records delimited by newline logfile 'l18.log' nobadfile fields missing field values are null (a varchar(2,20), b char(2))) location ('w.dat');
select * from zt;
host sed -n '/^Field Def/,$p' /tmp/bff/l18.log
prompt ## 19 fields missing field values are null (a varchar(3), b char(2))
alter table zt access parameters (records delimited by newline logfile 'l19.log' nobadfile fields missing field values are null (a varchar(3), b char(2))) location ('w.dat');
select * from zt;
host sed -n '/^Field Def/,$p' /tmp/bff/l19.log
prompt ## 20 fields missing field values are null (a varcharc(3,20), b char(2))
alter table zt access parameters (records delimited by newline logfile 'l20.log' nobadfile fields missing field values are null (a varcharc(3,20), b char(2))) location ('c.dat');
select * from zt;
host sed -n '/^Field Def/,$p' /tmp/bff/l20.log
prompt ## 21 fields missing field values are null (a varcharc(3,4), b char(2))
alter table zt access parameters (records delimited by newline logfile 'l21.log' nobadfile fields missing field values are null (a varcharc(3,4), b char(2))) location ('c.dat');
select * from zt;
host sed -n '/^Field Def/,$p' /tmp/bff/l21.log
prompt ## 22 fields missing field values are null (a varcharc(20), b char(2))
alter table zt access parameters (records delimited by newline logfile 'l22.log' nobadfile fields missing field values are null (a varcharc(20), b char(2))) location ('c.dat');
select * from zt;
host sed -n '/^Field Def/,$p' /tmp/bff/l22.log
prompt ## 23 fields (a varraw(2,20), b varraw(2,20))
alter table zr access parameters (records fixed 9 logfile 'l23.log' nobadfile fields (a varraw(2,20), b varraw(2,20))) location ('v.dat');
select * from zr;
host sed -n '/^Field Def/,$p' /tmp/bff/l23.log
prompt ## 24 fields (a varchar(2,20), b varchar(2,20))
alter table zt access parameters (records fixed 9 data is big endian logfile 'l24.log' nobadfile fields (a varchar(2,20), b varchar(2,20))) location ('be.dat');
select * from zt;
host sed -n '/^Field Def/,$p' /tmp/bff/l24.log
prompt ## 25 fields missing field values are null (a varrawc(3,20), b raw(2))
alter table zr access parameters (records delimited by newline logfile 'l25.log' nobadfile fields missing field values are null (a varrawc(3,20), b raw(2))) location ('c.dat');
select * from zr;
host sed -n '/^Field Def/,$p' /tmp/bff/l25.log
prompt ## 26 fields (a raw(2), b position(3:4) raw)
alter table zr access parameters (records fixed 4 logfile 'l26.log' nobadfile fields (a raw(2), b position(3:4) raw)) location ('r.dat');
select * from zr;
host sed -n '/^Field Def/,$p' /tmp/bff/l26.log
prompt ## 27 fields (a raw, b raw(3))
alter table zr access parameters (records fixed 4 logfile 'l27.log' nobadfile fields (a raw, b raw(3))) location ('r.dat');
select * from zr;
host sed -n '/^Field Def/,$p' /tmp/bff/l27.log
prompt ## 28 fields (a raw(2) nullif a = 'AB', b raw(2) defaultif (1:2) = 'CD')
alter table zt access parameters (records fixed 4 logfile 'l28.log' nobadfile fields (a raw(2) nullif a = 'AB', b raw(2) defaultif (1:2) = 'CD')) location ('r.dat');
select * from zt;
host sed -n '/^Field Def/,$p' /tmp/bff/l28.log
prompt ## 29 fields terminated by ',' missing field values are null (x char(6), y char(6), b char(6)) c
alter table zt access parameters (records delimited by newline logfile 'l29.log' nobadfile fields terminated by ',' missing field values are null (x char(6), y char(6), b char(6)) column transforms (a from startof x (2))) location ('t.dat');
select * from zt;
host sed -n '/^Field Def/,$p' /tmp/bff/l29.log
prompt ## 30 fields terminated by ',' missing field values are null (x char(6), y char(6)) column trans
alter table zt access parameters (records delimited by newline logfile 'l30.log' nobadfile fields terminated by ',' missing field values are null (x char(6), y char(6)) column transforms (a from concat(startof x (1), constant '-', startof y (3)), b from startof y (10))) location ('t.dat');
select * from zt;
host sed -n '/^Field Def/,$p' /tmp/bff/l30.log
prompt ## 31 fields terminated by ',' (x char(6), y char(6)) column transforms (a from startof y, b fro
alter table zt access parameters (records delimited by newline logfile 'l31.log' nobadfile fields terminated by ',' (x char(6), y char(6)) column transforms (a from startof y, b from null)) location ('t.dat');
select * from zt;
host sed -n '/^Field Def/,$p' /tmp/bff/l31.log
prompt ## 32 fields terminated by ',' (x char(6), y char(6)) column transforms (a from startof q (2), b
alter table zt access parameters (records delimited by newline logfile 'l32.log' nobadfile fields terminated by ',' (x char(6), y char(6)) column transforms (a from startof q (2), b from null)) location ('t.dat');
select * from zt;
host sed -n '/^Field Def/,$p' /tmp/bff/l32.log
prompt ## 33 fields terminated by ',' (a integer external(6), b integer(4))
alter table zt access parameters (records delimited by newline logfile 'l33.log' nobadfile fields terminated by ',' (a integer external(6), b integer(4))) location ('t.dat');
select * from zt;
host sed -n '/^Field Def/,$p' /tmp/bff/l33.log
prompt ## 34 fields terminated by ',' (a raw(2), b char(4))
alter table zt access parameters (records delimited by newline logfile 'l34.log' nobadfile fields terminated by ',' (a raw(2), b char(4))) location ('t.dat');
select * from zt;
host sed -n '/^Field Def/,$p' /tmp/bff/l34.log
prompt ## 35 fields (a integer(5.1), b integer(4))
alter table zn access parameters (records fixed 8 logfile 'l35.log' nobadfile fields (a integer(5.1), b integer(4))) location ('i.dat');
select * from zn;
host sed -n '/^Field Def/,$p' /tmp/bff/l35.log
prompt ## 36 fields (a unsigned float, b integer(4))
alter table zn access parameters (records fixed 8 logfile 'l36.log' nobadfile fields (a unsigned float, b integer(4))) location ('i.dat');
select * from zn;
host sed -n '/^Field Def/,$p' /tmp/bff/l36.log
prompt ## 37 fields (a varchar, b integer(4))
alter table zt access parameters (records fixed 8 logfile 'l37.log' nobadfile fields (a varchar, b integer(4))) location ('i.dat');
select * from zt;
host sed -n '/^Field Def/,$p' /tmp/bff/l37.log
prompt ## 38 fields (a varcharc, b integer(4))
alter table zt access parameters (records fixed 8 logfile 'l38.log' nobadfile fields (a varcharc, b integer(4))) location ('i.dat');
select * from zt;
host sed -n '/^Field Def/,$p' /tmp/bff/l38.log
prompt ## 39 fields (a varraw(2,3,4), b integer(4))
alter table zt access parameters (records fixed 8 logfile 'l39.log' nobadfile fields (a varraw(2,3,4), b integer(4))) location ('i.dat');
select * from zt;
host sed -n '/^Field Def/,$p' /tmp/bff/l39.log
prompt ## 40 fields (a decimal, b integer(4))
alter table zt access parameters (records fixed 8 logfile 'l40.log' nobadfile fields (a decimal, b integer(4))) location ('i.dat');
select * from zt;
host sed -n '/^Field Def/,$p' /tmp/bff/l40.log
prompt ## 41 fields (a zoned, b integer(4))
alter table zt access parameters (records fixed 8 logfile 'l41.log' nobadfile fields (a zoned, b integer(4))) location ('i.dat');
select * from zt;
host sed -n '/^Field Def/,$p' /tmp/bff/l41.log
prompt ## 42 fields (a binary_float(3), b integer(4))
alter table zt access parameters (records fixed 8 logfile 'l42.log' nobadfile fields (a binary_float(3), b integer(4))) location ('i.dat');
select * from zt;
host sed -n '/^Field Def/,$p' /tmp/bff/l42.log
prompt ## 43 fields (a raw(2), b raw(3))
alter table zt access parameters (records fixed 4 logfile 'l43.log' nobadfile fields (a raw(2), b raw(3))) location ('r.dat');
select * from zt;
host sed -n '/^Field Def/,$p' /tmp/bff/l43.log
drop table zn;
drop table zt;
drop table zr;
drop directory zd;
