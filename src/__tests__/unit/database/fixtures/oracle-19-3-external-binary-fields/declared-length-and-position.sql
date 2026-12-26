set define off tab off null ~
host mkdir -p /tmp/bfe && cd /tmp/bfe && printf 'abcdefgh\n' > c.dat
create directory zd as '/tmp/bfe';
create table zv (d varchar2(40), e varchar2(10)) organization external (type oracle_loader default directory zd access parameters (records delimited by newline logfile 'a.log' nobadfile fields (d position(1:3) char(2), e char(2))) location ('c.dat')) reject limit unlimited;
select d, e from zv;
host sed -n '/Data Source/,$p' /tmp/bfe/a.log
alter table zv access parameters (records delimited by newline logfile 'b.log' nobadfile fields (d position(1:3) char(5), e char(2)));
select d, e from zv;
host sed -n '/Data Source/,$p' /tmp/bfe/b.log
alter table zv access parameters (records delimited by newline logfile 'c.log' nobadfile fields (d position(1:3) integer external(2), e char(2)));
select d, e from zv;
alter table zv access parameters (records delimited by newline logfile 'd.log' nobadfile fields (d position(2:+3) char(2), e char(2)));
select d, e from zv;
alter table zv access parameters (records delimited by newline logfile 'e.log' nobadfile fields (d position(1:3) char(2) terminated by 'b', e char(2)));
select d, e from zv;
drop table zv;
drop directory zd;
