set define off
set lines 1000 pages 100 tab off trimspool on
host mkdir -p /tmp/xtd4; printf '1,alpha\n2,beta\n' > /tmp/xtd4/a.csv
create or replace directory zd as '/tmp/xtd4';
create table zxt (id number, name varchar2(10)) organization external (type oracle_loader default directory zd location ('a.csv')) reject limit unlimited;
prompt ## zorg
alter table zxt access parameters (zorg);
select * from zxt;
prompt ## records
alter table zxt access parameters (records);
select * from zxt;
prompt ## records delimited zorg
alter table zxt access parameters (records delimited zorg);
select * from zxt;
prompt ## records delimited by zorg
alter table zxt access parameters (records delimited by zorg);
select * from zxt;
prompt ## records delimited by newline zorg
alter table zxt access parameters (records delimited by newline zorg);
select * from zxt;
prompt ## records delimited by newline skip zorg
alter table zxt access parameters (records delimited by newline skip zorg);
select * from zxt;
prompt ## records delimited by newline logfile zorg
alter table zxt access parameters (records delimited by newline logfile zorg);
select * from zxt;
prompt ## records delimited by newline badfile zd:zorg
alter table zxt access parameters (records delimited by newline badfile zd:zorg);
select * from zxt;
prompt ## records delimited by newline badfile zd 'x'
alter table zxt access parameters (records delimited by newline badfile zd 'x');
select * from zxt;
prompt ## records delimited by newline load zorg
alter table zxt access parameters (records delimited by newline load zorg);
select * from zxt;
prompt ## records delimited by newline load when zorg
alter table zxt access parameters (records delimited by newline load when zorg);
select * from zxt;
prompt ## records delimited by newline load when (zorg)
alter table zxt access parameters (records delimited by newline load when (zorg));
select * from zxt;
prompt ## records delimited by newline load when (id zorg
alter table zxt access parameters (records delimited by newline load when (id zorg);
select * from zxt;
prompt ## records delimited by newline load when (id = zorg)
alter table zxt access parameters (records delimited by newline load when (id = zorg));
select * from zxt;
prompt ## records fixed zorg
alter table zxt access parameters (records fixed zorg);
select * from zxt;
prompt ## records variable zorg
alter table zxt access parameters (records variable zorg);
select * from zxt;
prompt ## records characterset 1
alter table zxt access parameters (records characterset 1);
select * from zxt;
prompt ## fields zorg
alter table zxt access parameters (fields zorg);
select * from zxt;
prompt ## fields terminated by zorg
alter table zxt access parameters (fields terminated by zorg);
select * from zxt;
prompt ## fields enclosed zorg
alter table zxt access parameters (fields enclosed zorg);
select * from zxt;
prompt ## fields enclosed by zorg
alter table zxt access parameters (fields enclosed by zorg);
select * from zxt;
prompt ## fields optionally zorg
alter table zxt access parameters (fields optionally zorg);
select * from zxt;
prompt ## fields missing zorg
alter table zxt access parameters (fields missing zorg);
select * from zxt;
prompt ## fields missing field zorg
alter table zxt access parameters (fields missing field zorg);
select * from zxt;
prompt ## fields missing field values zorg
alter table zxt access parameters (fields missing field values zorg);
select * from zxt;
prompt ## fields missing field values are zorg
alter table zxt access parameters (fields missing field values are zorg);
select * from zxt;
prompt ## fields reject zorg
alter table zxt access parameters (fields reject zorg);
select * from zxt;
prompt ## fields reject rows with zorg
alter table zxt access parameters (fields reject rows with zorg);
select * from zxt;
prompt ## fields terminated by ',' zorg
alter table zxt access parameters (fields terminated by ',' zorg);
select * from zxt;
prompt ## fields terminated by ',' enclosed by '"' zorg
alter table zxt access parameters (fields terminated by ',' enclosed by '"' zorg);
select * from zxt;
prompt ## fields (zorg
alter table zxt access parameters (fields (zorg);
select * from zxt;
prompt ## fields (id zorg)
alter table zxt access parameters (fields (id zorg));
select * from zxt;
prompt ## fields (id, name
alter table zxt access parameters (fields (id, name);
select * from zxt;
prompt ## fields (id char zorg)
alter table zxt access parameters (fields (id char zorg));
select * from zxt;
prompt ## fields (id char(zorg))
alter table zxt access parameters (fields (id char(zorg)));
select * from zxt;
prompt ## fields (id char(10) zorg)
alter table zxt access parameters (fields (id char(10) zorg));
select * from zxt;
prompt ## fields (id position zorg)
alter table zxt access parameters (fields (id position zorg));
select * from zxt;
prompt ## fields (id position(zorg))
alter table zxt access parameters (fields (id position(zorg)));
select * from zxt;
prompt ## fields (id position(1 zorg))
alter table zxt access parameters (fields (id position(1 zorg)));
select * from zxt;
prompt ## fields (id char date_format zorg)
alter table zxt access parameters (fields (id char date_format zorg));
select * from zxt;
prompt ## fields (id char date_format date zorg)
alter table zxt access parameters (fields (id char date_format date zorg));
select * from zxt;
prompt ## fields (id char date_format date mask zorg)
alter table zxt access parameters (fields (id char date_format date mask zorg));
select * from zxt;
prompt ## fields (id char terminated by ',' zorg)
alter table zxt access parameters (fields (id char terminated by ',' zorg));
select * from zxt;
prompt ## fields (id) zorg
alter table zxt access parameters (fields (id) zorg);
select * from zxt;
prompt ## fields (id integer zorg)
alter table zxt access parameters (fields (id integer zorg));
select * from zxt;
prompt ## fields (id char nullif zorg)
alter table zxt access parameters (fields (id char nullif zorg));
select * from zxt;
prompt ## fields csv zorg
alter table zxt access parameters (fields csv zorg);
select * from zxt;
prompt ## fields ltrim zorg
alter table zxt access parameters (fields ltrim zorg);
select * from zxt;
prompt ## fields date_format zorg
alter table zxt access parameters (fields date_format zorg);
select * from zxt;
prompt ## records delimited by newline fields terminated by ',' (id) column transforms zorg
alter table zxt access parameters (records delimited by newline fields terminated by ',' (id) column transforms zorg);
select * from zxt;
prompt ## records delimited by newline nologfile logfile zorg
alter table zxt access parameters (records delimited by newline nologfile logfile zorg);
select * from zxt;
prompt ## records delimited by newline fields (id) column
alter table zxt access parameters (records delimited by newline fields (id) column);
select * from zxt;
prompt ## records delimited by 'x
alter table zxt access parameters (records delimited by 'x);
select * from zxt;
prompt ## records delimited by newline fields terminated by ',' records delimited by newline
alter table zxt access parameters (records delimited by newline fields terminated by ',' records delimited by newline);
select * from zxt;
drop table zxt;
drop directory zd;
