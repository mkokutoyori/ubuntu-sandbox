set define off
set lines 200 pages 100 tab off trimspool on
host mkdir -p /tmp/xtd5; printf '1,alpha\n2,beta\n\n3\nx,gamma\n4, sp ace \n5,"quo,te"\n6,beaucoup trop long\n,\n' > /tmp/xtd5/a.csv; printf '1alpha\n2beta \n3gam' > /tmp/xtd5/f.fix; printf '0081,alpha\n0072,beta\n' > /tmp/xtd5/v.dat; printf '1,2024\n2,20\n' > /tmp/xtd5/d.csv
create or replace directory zd as '/tmp/xtd5';
create table zxt (id number, name varchar2(10)) organization external (type oracle_loader default directory zd location ('a.csv')) reject limit unlimited;
prompt ## 0 
alter table zxt access parameters (records logfile 'l0.log' badfile 'l0.bad' discardfile 'l0.dsc' ) location ('a.csv');
select id, '['||name||']' name from zxt;
host cat /tmp/xtd5/l0.log | sed 's/[0-9]*:[0-9]*:[0-9]*/T/' | grep -v '^$'; for x in bad dsc; do test -f /tmp/xtd5/l0.$x && echo -- $x && cat /tmp/xtd5/l0.$x; done
prompt ## 1 records delimited by newline
alter table zxt access parameters (records delimited by newline logfile 'l1.log' badfile 'l1.bad' discardfile 'l1.dsc') location ('a.csv');
select id, '['||name||']' name from zxt;
host cat /tmp/xtd5/l1.log | sed 's/[0-9]*:[0-9]*:[0-9]*/T/' | grep -v '^$'; for x in bad dsc; do test -f /tmp/xtd5/l1.$x && echo -- $x && cat /tmp/xtd5/l1.$x; done
prompt ## 2 fields terminated by ','
alter table zxt access parameters (records logfile 'l2.log' badfile 'l2.bad' discardfile 'l2.dsc' fields terminated by ',') location ('a.csv');
select id, '['||name||']' name from zxt;
host cat /tmp/xtd5/l2.log | sed 's/[0-9]*:[0-9]*:[0-9]*/T/' | grep -v '^$'; for x in bad dsc; do test -f /tmp/xtd5/l2.$x && echo -- $x && cat /tmp/xtd5/l2.$x; done
prompt ## 3 records delimited by newline skip 1 fields terminated by ',' missing field values are null
alter table zxt access parameters (records delimited by newline logfile 'l3.log' badfile 'l3.bad' discardfile 'l3.dsc' skip 1 fields terminated by ',' missing field values are null) location ('a.csv');
select id, '['||name||']' name from zxt;
host cat /tmp/xtd5/l3.log | sed 's/[0-9]*:[0-9]*:[0-9]*/T/' | grep -v '^$'; for x in bad dsc; do test -f /tmp/xtd5/l3.$x && echo -- $x && cat /tmp/xtd5/l3.$x; done
prompt ## 4 records delimited by newline fields terminated by ',' optionally enclosed by "'" ltrim reject rows with all null fields (id char(3), name char(20) nullif name = 'beta')
alter table zxt access parameters (records delimited by newline logfile 'l4.log' badfile 'l4.bad' discardfile 'l4.dsc' fields terminated by ',' optionally enclosed by "'" ltrim reject rows with all null fields (id char(3), name char(20) nullif name = 'beta')) location ('a.csv');
select id, '['||name||']' name from zxt;
host cat /tmp/xtd5/l4.log | sed 's/[0-9]*:[0-9]*:[0-9]*/T/' | grep -v '^$'; for x in bad dsc; do test -f /tmp/xtd5/l4.$x && echo -- $x && cat /tmp/xtd5/l4.$x; done
prompt ## 5 records delimited by '\n' fields terminated by whitespace
alter table zxt access parameters (records delimited by '\n' logfile 'l5.log' badfile 'l5.bad' discardfile 'l5.dsc' fields terminated by whitespace) location ('a.csv');
select id, '['||name||']' name from zxt;
host cat /tmp/xtd5/l5.log | sed 's/[0-9]*:[0-9]*:[0-9]*/T/' | grep -v '^$'; for x in bad dsc; do test -f /tmp/xtd5/l5.$x && echo -- $x && cat /tmp/xtd5/l5.$x; done
prompt ## 6 records delimited by newline fields csv with embedded
alter table zxt access parameters (records delimited by newline logfile 'l6.log' badfile 'l6.bad' discardfile 'l6.dsc' fields csv with embedded) location ('a.csv');
select id, '['||name||']' name from zxt;
host cat /tmp/xtd5/l6.log | sed 's/[0-9]*:[0-9]*:[0-9]*/T/' | grep -v '^$'; for x in bad dsc; do test -f /tmp/xtd5/l6.$x && echo -- $x && cat /tmp/xtd5/l6.$x; done
prompt ## 7 records delimited by newline fields csv without embedded missing field values are null
alter table zxt access parameters (records delimited by newline logfile 'l7.log' badfile 'l7.bad' discardfile 'l7.dsc' fields csv without embedded missing field values are null) location ('a.csv');
select id, '['||name||']' name from zxt;
host cat /tmp/xtd5/l7.log | sed 's/[0-9]*:[0-9]*:[0-9]*/T/' | grep -v '^$'; for x in bad dsc; do test -f /tmp/xtd5/l7.$x && echo -- $x && cat /tmp/xtd5/l7.$x; done
prompt ## 8 records delimited by newline load when (1:1) = '1' fields terminated by ','
alter table zxt access parameters (records delimited by newline logfile 'l8.log' badfile 'l8.bad' discardfile 'l8.dsc' load when (1:1) = '1' fields terminated by ',') location ('a.csv');
select id, '['||name||']' name from zxt;
host cat /tmp/xtd5/l8.log | sed 's/[0-9]*:[0-9]*:[0-9]*/T/' | grep -v '^$'; for x in bad dsc; do test -f /tmp/xtd5/l8.$x && echo -- $x && cat /tmp/xtd5/l8.$x; done
prompt ## 9 records delimited by newline load when ((id = '1') or (id = '2')) fields terminated by ','
alter table zxt access parameters (records delimited by newline logfile 'l9.log' badfile 'l9.bad' discardfile 'l9.dsc' load when ((id = '1') or (id = '2')) fields terminated by ',') location ('a.csv');
select id, '['||name||']' name from zxt;
host cat /tmp/xtd5/l9.log | sed 's/[0-9]*:[0-9]*:[0-9]*/T/' | grep -v '^$'; for x in bad dsc; do test -f /tmp/xtd5/l9.$x && echo -- $x && cat /tmp/xtd5/l9.$x; done
prompt ## 10 records delimited by newline load when (id != '1' and id != '3') fields terminated by ','
alter table zxt access parameters (records delimited by newline logfile 'l10.log' badfile 'l10.bad' discardfile 'l10.dsc' load when (id != '1' and id != '3') fields terminated by ',') location ('a.csv');
select id, '['||name||']' name from zxt;
host cat /tmp/xtd5/l10.log | sed 's/[0-9]*:[0-9]*:[0-9]*/T/' | grep -v '^$'; for x in bad dsc; do test -f /tmp/xtd5/l10.$x && echo -- $x && cat /tmp/xtd5/l10.$x; done
prompt ## 11 records delimited by newline fields terminated by ',' lrtrim (id integer external, name)
alter table zxt access parameters (records delimited by newline logfile 'l11.log' badfile 'l11.bad' discardfile 'l11.dsc' fields terminated by ',' lrtrim (id integer external, name)) location ('a.csv');
select id, '['||name||']' name from zxt;
host cat /tmp/xtd5/l11.log | sed 's/[0-9]*:[0-9]*:[0-9]*/T/' | grep -v '^$'; for x in bad dsc; do test -f /tmp/xtd5/l11.$x && echo -- $x && cat /tmp/xtd5/l11.$x; done
prompt ## 12 records delimited by newline fields terminated by 0x'2C' (id char, name char)
alter table zxt access parameters (records delimited by newline logfile 'l12.log' badfile 'l12.bad' discardfile 'l12.dsc' fields terminated by 0x'2C' (id char, name char)) location ('a.csv');
select id, '['||name||']' name from zxt;
host cat /tmp/xtd5/l12.log | sed 's/[0-9]*:[0-9]*:[0-9]*/T/' | grep -v '^$'; for x in bad dsc; do test -f /tmp/xtd5/l12.$x && echo -- $x && cat /tmp/xtd5/l12.$x; done
prompt ## 13 records delimited by newline fields (id position(1:1) char, name position(3:7))
alter table zxt access parameters (records delimited by newline logfile 'l13.log' badfile 'l13.bad' discardfile 'l13.dsc' fields (id position(1:1) char, name position(3:7))) location ('a.csv');
select id, '['||name||']' name from zxt;
host cat /tmp/xtd5/l13.log | sed 's/[0-9]*:[0-9]*:[0-9]*/T/' | grep -v '^$'; for x in bad dsc; do test -f /tmp/xtd5/l13.$x && echo -- $x && cat /tmp/xtd5/l13.$x; done
prompt ## 14 records delimited by newline fields (id (1) char(1), name (3:*+2) char(3))
alter table zxt access parameters (records delimited by newline logfile 'l14.log' badfile 'l14.bad' discardfile 'l14.dsc' fields (id (1) char(1), name (3:*+2) char(3))) location ('a.csv');
select id, '['||name||']' name from zxt;
host cat /tmp/xtd5/l14.log | sed 's/[0-9]*:[0-9]*:[0-9]*/T/' | grep -v '^$'; for x in bad dsc; do test -f /tmp/xtd5/l14.$x && echo -- $x && cat /tmp/xtd5/l14.$x; done
prompt ## 15 records delimited by newline fields terminated by ',' (name, id)
alter table zxt access parameters (records delimited by newline logfile 'l15.log' badfile 'l15.bad' discardfile 'l15.dsc' fields terminated by ',' (name, id)) location ('a.csv');
select id, '['||name||']' name from zxt;
host cat /tmp/xtd5/l15.log | sed 's/[0-9]*:[0-9]*:[0-9]*/T/' | grep -v '^$'; for x in bad dsc; do test -f /tmp/xtd5/l15.$x && echo -- $x && cat /tmp/xtd5/l15.$x; done
prompt ## 16 records delimited by newline characterset we8iso8859p1 fields terminated by ',' notrim
alter table zxt access parameters (records delimited by newline logfile 'l16.log' badfile 'l16.bad' discardfile 'l16.dsc' characterset we8iso8859p1 fields terminated by ',' notrim) location ('a.csv');
select id, '['||name||']' name from zxt;
host cat /tmp/xtd5/l16.log | sed 's/[0-9]*:[0-9]*:[0-9]*/T/' | grep -v '^$'; for x in bad dsc; do test -f /tmp/xtd5/l16.$x && echo -- $x && cat /tmp/xtd5/l16.$x; done
prompt ## 17 records delimited by newline readsize 1048576 fields terminated by ',' enclosed by '"'
alter table zxt access parameters (records delimited by newline logfile 'l17.log' badfile 'l17.bad' discardfile 'l17.dsc' readsize 1048576 fields terminated by ',' enclosed by '"') location ('a.csv');
select id, '['||name||']' name from zxt;
host cat /tmp/xtd5/l17.log | sed 's/[0-9]*:[0-9]*:[0-9]*/T/' | grep -v '^$'; for x in bad dsc; do test -f /tmp/xtd5/l17.$x && echo -- $x && cat /tmp/xtd5/l17.$x; done
prompt ## 18 records fixed 7 fields (id char(1), name char(5))
alter table zxt access parameters (records fixed 7 logfile 'l18.log' badfile 'l18.bad' discardfile 'l18.dsc' fields (id char(1), name char(5))) location ('f.fix');
select id, '['||name||']' name from zxt;
host cat /tmp/xtd5/l18.log | sed 's/[0-9]*:[0-9]*:[0-9]*/T/' | grep -v '^$'; for x in bad dsc; do test -f /tmp/xtd5/l18.$x && echo -- $x && cat /tmp/xtd5/l18.$x; done
prompt ## 19 records fixed 7 fields (id position(1:1) integer external(1), name position(2:6) char(5))
alter table zxt access parameters (records fixed 7 logfile 'l19.log' badfile 'l19.bad' discardfile 'l19.dsc' fields (id position(1:1) integer external(1), name position(2:6) char(5))) location ('f.fix');
select id, '['||name||']' name from zxt;
host cat /tmp/xtd5/l19.log | sed 's/[0-9]*:[0-9]*:[0-9]*/T/' | grep -v '^$'; for x in bad dsc; do test -f /tmp/xtd5/l19.$x && echo -- $x && cat /tmp/xtd5/l19.$x; done
prompt ## 20 records variable 3 fields terminated by ','
alter table zxt access parameters (records variable 3 logfile 'l20.log' badfile 'l20.bad' discardfile 'l20.dsc' fields terminated by ',') location ('v.dat');
select id, '['||name||']' name from zxt;
host cat /tmp/xtd5/l20.log | sed 's/[0-9]*:[0-9]*:[0-9]*/T/' | grep -v '^$'; for x in bad dsc; do test -f /tmp/xtd5/l20.$x && echo -- $x && cat /tmp/xtd5/l20.$x; done
prompt ## 21 records delimited by newline fields terminated by ',' (id, name char date_format date mask 'YYYY')
alter table zxt access parameters (records delimited by newline logfile 'l21.log' badfile 'l21.bad' discardfile 'l21.dsc' fields terminated by ',' (id, name char date_format date mask 'YYYY')) location ('d.csv');
select id, '['||name||']' name from zxt;
host cat /tmp/xtd5/l21.log | sed 's/[0-9]*:[0-9]*:[0-9]*/T/' | grep -v '^$'; for x in bad dsc; do test -f /tmp/xtd5/l21.$x && echo -- $x && cat /tmp/xtd5/l21.$x; done
prompt ## 22 records delimited by newline fields terminated by ',' (id recnum, name char(20))
alter table zxt access parameters (records delimited by newline logfile 'l22.log' badfile 'l22.bad' discardfile 'l22.dsc' fields terminated by ',' (id recnum, name char(20))) location ('d.csv');
select id, '['||name||']' name from zxt;
host cat /tmp/xtd5/l22.log | sed 's/[0-9]*:[0-9]*:[0-9]*/T/' | grep -v '^$'; for x in bad dsc; do test -f /tmp/xtd5/l22.$x && echo -- $x && cat /tmp/xtd5/l22.$x; done
prompt ## 23 records delimited by newline fields terminated by ',' (id, name) column transforms (name from constant 'k')
alter table zxt access parameters (records delimited by newline logfile 'l23.log' badfile 'l23.bad' discardfile 'l23.dsc' fields terminated by ',' (id, name) column transforms (name from constant 'k')) location ('a.csv');
select id, '['||name||']' name from zxt;
host cat /tmp/xtd5/l23.log | sed 's/[0-9]*:[0-9]*:[0-9]*/T/' | grep -v '^$'; for x in bad dsc; do test -f /tmp/xtd5/l23.$x && echo -- $x && cat /tmp/xtd5/l23.$x; done
prompt ## 24 records delimited by newline fields terminated by ',' (id, x) column transforms (name from concat (x, constant '-', id))
alter table zxt access parameters (records delimited by newline logfile 'l24.log' badfile 'l24.bad' discardfile 'l24.dsc' fields terminated by ',' (id, x) column transforms (name from concat (x, constant '-', id))) location ('a.csv');
select id, '['||name||']' name from zxt;
host cat /tmp/xtd5/l24.log | sed 's/[0-9]*:[0-9]*:[0-9]*/T/' | grep -v '^$'; for x in bad dsc; do test -f /tmp/xtd5/l24.$x && echo -- $x && cat /tmp/xtd5/l24.$x; done
prompt ## 25 records delimited by newline fields terminated by ',' (id, x) column transforms (name from null)
alter table zxt access parameters (records delimited by newline logfile 'l25.log' badfile 'l25.bad' discardfile 'l25.dsc' fields terminated by ',' (id, x) column transforms (name from null)) location ('a.csv');
select id, '['||name||']' name from zxt;
host cat /tmp/xtd5/l25.log | sed 's/[0-9]*:[0-9]*:[0-9]*/T/' | grep -v '^$'; for x in bad dsc; do test -f /tmp/xtd5/l25.$x && echo -- $x && cat /tmp/xtd5/l25.$x; done
prompt ## 26 records delimited by newline ignore_blank_lines fields terminated by ','
alter table zxt access parameters (records delimited by newline logfile 'l26.log' badfile 'l26.bad' discardfile 'l26.dsc' ignore_blank_lines fields terminated by ',') location ('a.csv');
select id, '['||name||']' name from zxt;
host cat /tmp/xtd5/l26.log | sed 's/[0-9]*:[0-9]*:[0-9]*/T/' | grep -v '^$'; for x in bad dsc; do test -f /tmp/xtd5/l26.$x && echo -- $x && cat /tmp/xtd5/l26.$x; done
prompt ## 27 records delimited by newline fields terminated by ',' truncate_columns
alter table zxt access parameters (records delimited by newline logfile 'l27.log' badfile 'l27.bad' discardfile 'l27.dsc' fields terminated by ',' truncate_columns) location ('a.csv');
select id, '['||name||']' name from zxt;
host cat /tmp/xtd5/l27.log | sed 's/[0-9]*:[0-9]*:[0-9]*/T/' | grep -v '^$'; for x in bad dsc; do test -f /tmp/xtd5/l27.$x && echo -- $x && cat /tmp/xtd5/l27.$x; done
drop table zxt;
drop directory zd;
