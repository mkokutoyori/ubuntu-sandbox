set define off
set lines 170 pages 100 tab off
host mkdir -p /tmp/xtd3
host printf '1,alpha\n2,beta\nx,gamma\n4,delta much too long\n5\n' > /tmp/xtd3/a.csv
create user zcu identified by "Zcu_12345" quota unlimited on users;
create user zcv identified by "Zcv_12345" quota unlimited on users;
grant create session, create table to zcu, zcv;
create or replace directory zd as '/tmp/xtd3';
create or replace directory zlog as '/tmp/xtd3';
create or replace directory zno as '/tmp/xtd3/none';
grant read, write on directory zd to zcu;
connect zcu/Zcu_12345
create table b1 (id number, name varchar2(10)) organization external (type oracle_loader default directory zd access parameters (records delimited by newline badfile 'b1.bad' logfile 'b1.log' discardfile 'b1.dsc' load when (name != 'beta') fields terminated by ',') location ('a.csv')) reject limit unlimited;
select * from b1;
host LC_ALL=C ls -1 /tmp/xtd3
host cat /tmp/xtd3/b1.bad; echo --; cat /tmp/xtd3/b1.dsc; echo --; cat -A /tmp/xtd3/b1.log
select * from b1 where id = 1;
host grep -c opened /tmp/xtd3/b1.log
host wc -l /tmp/xtd3/b1.bad
grant select on b1 to zcv;
connect zcv/Zcv_12345
select * from zcu.b1;
create table c1 (id number) organization external (type oracle_loader default directory zd location ('a.csv'));
connect / as sysdba
grant read on directory zd to zcv;
connect zcv/Zcv_12345
select * from zcu.b1;
connect / as sysdba
grant write on directory zd to zcv;
connect zcv/Zcv_12345
select count(*) from zcu.b1;
connect / as sysdba
create table zz1 (id number, name varchar2(10)) organization external (type oracle_loader default directory zno access parameters (records delimited by newline fields terminated by ',') location ('a.csv')) reject limit unlimited;
select * from zz1;
alter table zz1 access parameters (records delimited by newline nologfile nobadfile fields terminated by ',');
select * from zz1;
alter table zz1 access parameters (records delimited by newline logfile zlog:'zz1.log' nobadfile nodiscardfile fields terminated by ',') default directory zd;
select * from zz1;
drop directory zd;
select * from zz1;
drop table zz1;
create or replace directory zd as '/tmp/xtd3';
grant read, write on directory zd to zcu;
connect zcu/Zcu_12345
create table d1 organization external (type oracle_datapump default directory zd location ('d1.dmp')) as select level id, 'n' || level name, date '2024-01-01' + level d from dual connect by level < 4;
select * from d1;
create table d1b organization external (type oracle_datapump default directory zd location ('d1.dmp')) as select 1 id from dual;
create table d2 (id number, name varchar2(41), d date) organization external (type oracle_datapump default directory zd location ('d1.dmp'));
select * from d2;
create table d3 (id number, zorg varchar2(41)) organization external (type oracle_datapump default directory zd location ('d1.dmp'));
select * from d3;
create table d4 (id number, zorg varchar2(41)) organization external (type oracle_datapump default directory zd location ('a.csv'));
select * from d4;
create table d5 organization external (type oracle_loader default directory zd location ('d5.csv')) as select 1 id from dual;
insert into d1 values (1, 'a', sysdate);
drop table d1;
host LC_ALL=C ls -1 /tmp/xtd3 | sed 's/_[0-9]*\./_n./'
host cat -A $(LC_ALL=C ls -1 /tmp/xtd3/D1_*.log) | sed 's/[0-9]*:[0-9]*:[0-9]*/T/g' | head -30
create table g1 (id number) organization external (type oracle_loader default directory zd);
select * from g1;
create table g2 (id number) organization external (default directory zd location ('a.csv'));
select type_name from user_external_tables where table_name = 'G2';
create table g3 (id number) organization external;
create table g3 (id number) organization external (type oracle_loader default directory zd access parameters (fields terminated by ',' skip 1) location ('a.csv'));
select * from g3;
select dbms_metadata.get_ddl('TABLE','B1') from dual;
set long 5000
select dbms_metadata.get_ddl('TABLE','B1') from dual;
explain plan for select * from b1;
select * from table(dbms_xplan.display);
desc user_external_tables
desc user_external_locations
connect / as sysdba
drop user zcu cascade;
drop user zcv cascade;
drop directory zd;
drop directory zlog;
drop directory zno;
