create user zown identified by "Zmv#2026x" quota 5m on users;
create user zmv identified by "Zmv#2026x";
create user zdb identified by "Zmv#2026x";
create user zmt identified by "Zmv#2026x";
grant create session to zmv;
grant dba to zdb;
grant create session, manage tablespace to zmt;
create table zown.t(x number, y number) tablespace users;
create table zown.g(x number, y number) tablespace users;
create view zown.v as select x from zown.g;
create view zown.gv as select x from zown.g;
create sequence zown.s;
create sequence zown.gs;
create synonym zown.sy for zown.t;
create procedure zown.p as begin null; end;
/
create package zown.pk as procedure q; end;
/
create type zown.ty as object (a number);
/
create trigger zown.tr before insert on zown.t begin null; end;
/
grant select on zown.g to zmv;
grant select on zown.gv to zmv;
grant select on zown.gs to zmv;
create tablespace mt datafile '/tmp/rgt_a.dbf' size 5m;
connect zmv/"Zmv#2026x"
alter database datafile 1 autoextend on;
alter database add logfile group 9 '/tmp/r9.log' size 10m;
alter database force logging;
alter database flashback on;
alter database backup controlfile to trace;
alter database archivelog;
alter system checkpoint;
alter tablespace users offline;
alter tablespace zorg offline;
drop tablespace users;
drop tablespace zorg;
create pfile='/tmp/p.ora' from spfile;
create spfile='/tmp/s.ora' from pfile;
create restore point rr;
drop restore point rr;
flashback database to scn 1;
archive log list
alter view zown.v compile;
alter sequence zown.s increment by 2;
alter sequence zown.gs increment by 2;
alter procedure zown.p compile;
alter package zown.pk compile;
alter type zown.ty compile;
alter trigger zown.tr disable;
alter procedure zown.nop compile;
drop view zown.v;
drop view zown.gv;
drop sequence zown.s;
drop sequence zown.gs;
drop synonym zown.sy;
drop trigger zown.tr;
drop package zown.pk;
drop procedure zown.p;
drop procedure zown.nop;
drop type zown.ty;
merge into zown.t using dual on (x=1) when matched then update set y=2;
merge into zown.g using dual on (x=1) when matched then update set y=2;
select zown.s.nextval from dual;
select zown.gs.nextval from dual;
comment on table zown.t is 'x';
comment on table zown.g is 'x';
purge dba_recyclebin;
flashback table zown.g to before drop;
exec dbms_stats.gather_table_stats('ZOWN','T')
exec dbms_stats.gather_schema_stats('ZOWN')
exec dbms_stats.delete_table_stats('ZOWN','T')
connect zmt/"Zmv#2026x"
alter tablespace mt offline;
alter tablespace mt online;
alter tablespace mt read only;
alter tablespace mt read write;
alter tablespace mt nologging;
alter tablespace mt retention guarantee;
alter tablespace mt coalesce;
alter tablespace mt offline immediate;
alter tablespace mt add datafile '/tmp/rgt_b.dbf' size 5m;
alter tablespace mt default table compress;
alter tablespace mt rename datafile '/a' to '/b';
drop tablespace mt;
connect zdb/"Zmv#2026x"
create pfile='/tmp/p9.ora' from spfile;
create restore point zrr;
drop restore point zrr;
create restore point zrr guarantee flashback database;
flashback database to scn 1;
purge dba_recyclebin;
grant execute on zown.nope to zmv;
alter sequence zown.s increment by 2;
alter procedure zown.p compile;
alter type zown.ty compile;
alter procedure zown.nop compile;
drop procedure zown.nop;
drop view zown.v;
exec dbms_stats.gather_table_stats('ZOWN','T')
connect / as sysdba
drop user zmv;
drop user zdb;
drop user zmt;
drop user zown cascade;
drop tablespace mt including contents and datafiles;
