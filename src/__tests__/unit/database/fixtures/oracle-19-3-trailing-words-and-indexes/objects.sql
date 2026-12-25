create user hbu identified by "Refuge-2450" quota 5m on users;
grant create session, create table, create view, create procedure, create sequence, create synonym, create trigger to hbu;
alter session set current_schema=hbu;
create table hbu.t (a number, b varchar2(10));
create index hbu.i on hbu.t(a);
create table hbu.p (a number) partition by range(a) (partition p1 values less than (10), partition p2 values less than (20));
alter table hbu.t move x;
create table hbu.t2 (a number) x;
alter index hbu.i rebuild x;
alter index hbu.i unusable x;
alter index hbu.i invisible x;
alter index hbu.i rebuild;
alter session set nls_language=american x;
alter session enable parallel dml x;
analyze table hbu.t compute statistics x;
analyze table hbu.t validate structure x;
create tablespace hbz datafile '/opt/oracle/oradata/ORCL/hbz.dbf' size 5m x;
alter database datafile 7 online x;
alter database default tablespace users x;
create profile hbp limit sessions_per_user 3 x;
alter profile default limit sessions_per_user unlimited x;
alter table hbu.t shrink space x;
alter table hbu.p truncate partition p1 x;
alter table hbu.p drop partition p1 x;
grant dba x;
alter system archive log current x;
alter database open x;
savepoint;
alter database backup controlfile to trace x;
create procedure hbu.pr is begin null; end;
/
drop procedure hbu.pr x;
alter procedure hbu.pr compile x;
create package hbu.pk is g number; function f return number; end;
/
create package body hbu.pk is function f return number is begin return 7; end; end;
/
drop package hbu.pk x;
alter package hbu.pk compile x;
drop table hbu.p x;
flashback table hbu.p to before drop x;
select hbu.pk.f from dual;
select hbu.pk.f() from dual;
create force view hbu.vf as select * from hbu.nope;
select status from dba_objects where owner='HBU' and object_name='VF';
create synonym hbu.st for hbu.t;
desc hbu.st
alter table hbu.st add (c number);
create index hbu.i2 on hbu.st(b);
comment on table hbu.st is 'x';
comment on column hbu.st.a is 'x';
create trigger hbu.tr before insert on hbu.st for each row begin null; end;
/
select trigger_name, table_owner, table_name from dba_triggers where owner='HBU';
alter trigger hbu.tr disable;
alter trigger hbu.tr disable x;
alter trigger hbu.tr rename to tr2;
drop user hbu cascade;
