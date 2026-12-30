set define off tab off null ~
host mkdir -p /tmp/bfc && cd /tmp/bfc && printf 'xx1' > z.dat && printf '\275' > e.dat && printf 'AB\303\251CD' > u.dat && printf '\001\000\000\000\351\000' > l.dat && printf '000yo\n' > c.dat
create directory zd as '/tmp/bfc';
create table zv (d varchar2(40)) organization external (type oracle_loader default directory zd access parameters (records fixed 3 logfile 'a.log' nobadfile fields (d zoned(3))) location ('z.dat')) reject limit unlimited;
select d from zv;
host tail -4 /tmp/bfc/a.log
alter table zv access parameters (records fixed 3 logfile 'b.log' nobadfile fields (d decimal(5))) location ('u.dat');
select d from zv;
host tail -4 /tmp/bfc/b.log
alter table zv access parameters (records fixed 6 nologfile nobadfile fields (x raw(2), d char(2), y char(2))) location ('u.dat');
select d from zv;
alter table zv access parameters (records fixed 6 characterset we8iso8859p1 nologfile nobadfile fields (x integer(4), d char(1), y char(1))) location ('l.dat');
select d from zv;
alter table zv access parameters (records fixed 6 logfile 'c.log' nobadfile fields (x raw(2), d char(2), y char(2)) column transforms (d from x)) location ('u.dat');
select d from zv;
alter table zv access parameters (records fixed 6 nologfile nobadfile fields (x raw(2), y char(2)) column transforms (d from concat(x, constant '-', y))) location ('u.dat');
select d from zv;
alter table zv access parameters (records fixed 6 nologfile nobadfile fields (x raw(2), y char(2)) column transforms (d from startof x (1))) location ('u.dat');
select d from zv;
alter table zv access parameters (records fixed 6 nologfile nobadfile fields (x raw(2), y char(2)) column transforms (d from startof y (1))) location ('u.dat');
select d, length(d), dump(d) from zv;
alter table zv access parameters (records fixed 6 nologfile nobadfile load when (x = 'AB') fields (x raw(2), d char(2))) location ('u.dat');
select d from zv;
alter table zv access parameters (records fixed 6 nologfile nobadfile fields (x raw(2), d float external(2))) location ('u.dat');
select d from zv;
alter table zv access parameters (records fixed 6 logfile 'd.log' nobadfile fields (x raw(2), d double, y unsigned integer external(2), z zoned external(3), w decimal external(3))) location ('u.dat');
select d from zv;
host sed -n '/Data Source/,$p' /tmp/bfc/d.log
alter table zv access parameters (records fixed 6 nologfile nobadfile fields (x raw(2), d decimal(5,2,1))) location ('u.dat');
select d from zv;
alter table zv access parameters (records fixed 6 nologfile nobadfile fields (x raw(2), d varchar(20) terminated by ',')) location ('u.dat');
select d from zv;
alter table zv access parameters (records fixed 6 nologfile nobadfile fields (x raw(2), d varcharc(1,20) zorg)) location ('u.dat');
select d from zv;
alter table zv access parameters (records fixed 6 nologfile nobadfile fields (x raw(2) zorg, d char(1))) location ('u.dat');
select d from zv;
alter table zv access parameters (records fixed 6 nologfile nobadfile fields (x integer(4) zorg, d char(1))) location ('u.dat');
select d from zv;
alter table zv access parameters (records fixed 6 nologfile nobadfile fields (x oracle_date zorg, d char(1))) location ('u.dat');
select d from zv;
alter table zv access parameters (records fixed 6 nologfile nobadfile fields (x decimal zorg, d char(1))) location ('u.dat');
select d from zv;
alter table zv access parameters (records fixed 6 nologfile nobadfile fields (x decimal(3) zorg, d char(1))) location ('u.dat');
select d from zv;
alter table zv access parameters (records fixed 6 nologfile nobadfile fields (x zoned(3) zorg, d char(1))) location ('u.dat');
select d from zv;
alter table zv access parameters (records fixed 6 nologfile nobadfile fields (x unsigned integer zorg, d char(1))) location ('u.dat');
select d from zv;
drop table zv;
drop directory zd;
