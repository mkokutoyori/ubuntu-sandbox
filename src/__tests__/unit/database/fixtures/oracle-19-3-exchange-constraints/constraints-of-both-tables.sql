set serveroutput on lines 140 pages 100
create user zerr identified by "Zerr#2026x" quota unlimited on users;
create table zerr.zf (id number primary key, v varchar2(10));
create table zerr.zp (id number, v varchar2(10), n number) partition by range (id) (partition p1 values less than (10), partition p2 values less than (20));
create table zerr.zx (id number, v varchar2(10), n number);
insert into zerr.zx values (1, 'x', 1);
prompt == check on the partitioned table
alter table zerr.zp add constraint zpc check (n > 0);
alter table zerr.zp exchange partition p1 with table zerr.zx;
prompt == same check on both
alter table zerr.zx add constraint zxc check (n > 0);
alter table zerr.zp exchange partition p1 with table zerr.zx;
prompt == another check text
alter table zerr.zx drop constraint zxc;
alter table zerr.zx add constraint zxc check (n > 1);
alter table zerr.zp exchange partition p1 with table zerr.zx;
prompt == check only on the table
alter table zerr.zp drop constraint zpc;
alter table zerr.zp exchange partition p1 with table zerr.zx;
prompt == without validation
alter table zerr.zp exchange partition p1 with table zerr.zx without validation;
alter table zerr.zx drop constraint zxc;
prompt == not null
alter table zerr.zp modify n not null;
alter table zerr.zp exchange partition p1 with table zerr.zx;
alter table zerr.zx modify n not null;
alter table zerr.zp exchange partition p1 with table zerr.zx;
alter table zerr.zp modify n null;
alter table zerr.zp exchange partition p1 with table zerr.zx;
alter table zerr.zx modify n null;
prompt == unique
alter table zerr.zp add constraint zpu unique (id, n);
alter table zerr.zp exchange partition p1 with table zerr.zx;
alter table zerr.zx add constraint zxu unique (n, id);
alter table zerr.zp exchange partition p1 with table zerr.zx;
alter table zerr.zx drop constraint zxu;
alter table zerr.zx add constraint zxu unique (id, n);
alter table zerr.zp exchange partition p1 with table zerr.zx;
alter table zerr.zx disable constraint zxu;
alter table zerr.zp exchange partition p1 with table zerr.zx;
alter table zerr.zx disable constraint zxu;
alter table zerr.zp disable constraint zpu;
alter table zerr.zp exchange partition p1 with table zerr.zx;
alter table zerr.zp drop constraint zpu;
alter table zerr.zp exchange partition p1 with table zerr.zx;
alter table zerr.zx enable constraint zxu;
alter table zerr.zp exchange partition p1 with table zerr.zx;
alter table zerr.zx drop constraint zxu;
prompt == primary key
alter table zerr.zp add constraint zppk primary key (id) using index local;
alter table zerr.zp exchange partition p1 with table zerr.zx including indexes;
alter table zerr.zx add constraint zxpk primary key (id);
alter table zerr.zp exchange partition p1 with table zerr.zx including indexes;
alter table zerr.zp exchange partition p1 with table zerr.zx excluding indexes;
alter table zerr.zx drop constraint zxpk;
alter table zerr.zx add constraint zxuq unique (id);
alter table zerr.zp exchange partition p1 with table zerr.zx including indexes;
alter table zerr.zx drop constraint zxuq;
alter table zerr.zp drop constraint zppk;
prompt == foreign key
insert into zerr.zf select level, 'f' from dual connect by level < 30;
alter table zerr.zp add constraint zpfk foreign key (id) references zerr.zf;
alter table zerr.zp exchange partition p1 with table zerr.zx;
alter table zerr.zx add constraint zxfk foreign key (id) references zerr.zf on delete cascade;
alter table zerr.zp exchange partition p1 with table zerr.zx;
alter table zerr.zx drop constraint zxfk;
alter table zerr.zx add constraint zxfk foreign key (id) references zerr.zf;
alter table zerr.zp exchange partition p1 with table zerr.zx;
alter table zerr.zp drop constraint zpfk;
alter table zerr.zp exchange partition p1 with table zerr.zx;
alter table zerr.zx drop constraint zxfk;
prompt == referenced
alter table zerr.zx add constraint zxpk primary key (id);
create table zerr.zc (id number references zerr.zx);
alter table zerr.zp exchange partition p1 with table zerr.zx;
alter table zerr.zp add constraint zppk primary key (id);
alter table zerr.zp exchange partition p1 with table zerr.zx;
drop table zerr.zc;
create table zerr.zc (id number references zerr.zp);
alter table zerr.zp exchange partition p1 with table zerr.zx;
select count(*) from zerr.zx;
drop user zerr cascade;
exit
