set define off
set lines 170 pages 100 tab off define off trimspool on
column access_parameters format a70
column location format a10
column directory_name format a10
host mkdir -p /tmp/xtd6; printf '1,alpha\n2,beta\n' > /tmp/xtd6/a.csv; printf '3,c\n4\n' > /tmp/xtd6/b.csv; printf '1,"ab\ncd"\n2,"x" y\n3,"open\n4,ok\n' > /tmp/xtd6/q.csv; printf 'bonjour' > /tmp/xtd6/lob1.txt; printf '1,lob1.txt\n2,none.txt\n' > /tmp/xtd6/lob.csv; printf '1,abcdefghij\n' > /tmp/xtd6/long.csv; printf '1,2024-01-02\n2,02/03/2024\n3,2024-01-02\n' > /tmp/xtd6/dt.csv
create or replace directory zd as '/tmp/xtd6';
create or replace directory ze as '/tmp/xtd6';
create user zcu identified by "Zcu_12345" quota unlimited on users;
grant create session, create table to zcu;
grant read, write on directory zd to zcu;
grant write on directory ze to zcu;
connect zcu/Zcu_12345
create table h1 (id number, name varchar2(10)) organization external (type oracle_loader default directory zd access parameters (
    records delimited by newline
    logfile 'h1.log' badfile 'h1.bad' -- a comment
    fields terminated by ','
  ) location ('a.csv', 'b.csv'))
  reject limit unlimited;
select * from h1;
select access_parameters from user_external_tables;
host cat /tmp/xtd6/h1.log | sed 's/[0-9]*:[0-9]*:[0-9]*/T/g'
select location, directory_name from user_external_locations;
alter table h1 access parameters (records delimited by newline logfile 'h2.log' badfile 'h2.bad' fields csv with embedded) location ('q.csv');
select * from h1;
host cat /tmp/xtd6/h2.log | tail -12
alter table h1 access parameters (records delimited by newline logfile 'h3.log' badfile 'h3.bad' fields csv without embedded);
select * from h1;
host cat /tmp/xtd6/h3.log | tail -22
alter table h1 access parameters (records delimited by newline logfile 'h4.log' badfile 'h4.bad' fields terminated by ',' (id char, name char(4))) location ('long.csv');
select * from h1;
host cat /tmp/xtd6/h4.log | tail -6
alter table h1 access parameters (records delimited by newline
 nologfile
   zorg) location ('long.csv');
select * from h1;
alter table h1 default directory ze location ('a.csv') access parameters (records delimited by newline nologfile nobadfile fields terminated by ',');
select * from h1;
alter table h1 default directory zd location (ze:'a.csv') reject limit 5;
select * from h1;
select location, directory_name from user_external_locations;
create table h5 (id number, d date) organization external (type oracle_loader default directory zd access parameters (records delimited by newline logfile 'h5.log' badfile 'h5.bad' fields terminated by ',' (id, d date 'yyyy-mm-dd')) location ('dt.csv')) reject limit unlimited;
select * from h5;
host tail -20 /tmp/xtd6/h5.log
alter table h5 access parameters (records delimited by newline logfile 'h6.log' badfile 'h6.bad' fields terminated by ',');
select * from h5;
host tail -12 /tmp/xtd6/h6.log
create table h7 (id number, t clob) organization external (type oracle_loader default directory zd access parameters (records delimited by newline logfile 'h7.log' badfile 'h7.bad' fields terminated by ',' (id, f char(30)) column transforms (t from lobfile (f) from (zd) clob)) location ('lob.csv')) reject limit unlimited;
select * from h7;
host cat /tmp/xtd6/h7.log
create table g8 organization external (type oracle_datapump default directory zd access parameters (logfile zd:'g8.log') location ('g8.dmp')) as select level id from dual connect by level < 3;
host cat -A /tmp/xtd6/g8.log
select count(*) from g8;
host cat -A /tmp/xtd6/g8.log | grep -c opened
create table g9 (id varchar2(3)) organization external (type oracle_datapump default directory zd access parameters (nologfile) location ('g8.dmp'));
select * from g9;
create table g10 (id date) organization external (type oracle_datapump default directory zd access parameters (nologfile) location ('g8.dmp'));
select * from g10;
create table g11 organization external (type oracle_datapump default directory zd access parameters (zorg) location ('g11.dmp')) as select 1 id from dual;
create table g12 organization external (type oracle_datapump default directory zd access parameters (nologfile) location ('g12.dmp')) reject limit unlimited as select 1 id, cast(null as varchar2(3)) v, systimestamp t from dual;
select id, v from g12;
create table g13 organization external (type oracle_datapump default directory zd access parameters (nologfile)) as select 1 id from dual;
create table g14 organization external (type oracle_datapump default directory zd access parameters (nologfile compression enabled) location ('g14.dmp', 'g15.dmp')) as select 1 id from dual;
create global temporary table h8 (id number) organization external (type oracle_loader default directory zd location ('a.csv'));
create table h9 (id number, l long) organization external (type oracle_loader default directory zd location ('a.csv'));
create table h9 (id number default 5) organization external (type oracle_loader default directory zd location ('a.csv')) nologging;
create table h9 (id number default 5) organization external (type oracle_loader default directory zd location ('a.csv')) parallel 2 reject limit 3 nomonitoring;
create table h10 (id number) organization external (type oracle_loader default directory zd location ('a.csv') access parameters (nologfile));
create table h10 (id number) organization external (type oracle_loader location ('a.csv'));
select * from h10;
create table h11 (id number) reject limit 3;
create table h11 (id number);
alter table h11 reject limit 3;
alter table h11 location ('a.csv');
alter table h1 reject limit zorg;
merge into h1 using dual on (id = 1) when matched then update set name = 'x';
lock table h1 in exclusive mode;
select * from h1 for update;
select rowid from h1;
create view hv as select * from h1;
select count(*) from hv;
comment on table h1 is 'ext';
alter table h1 rename column name to nom;
select * from h1;
alter table h1 move;
alter table h1 read only;
flashback table h1 to before drop;
create or replace trigger h1t before insert on h1 begin null; end;
/
connect / as sysdba
drop user zcu cascade;
drop directory zd;
drop directory ze;
