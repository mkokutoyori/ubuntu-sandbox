set lines 140 pages 100
create user zerr identified by "Zerr#2026x" quota unlimited on users;
prompt == U1: U(id) / U(id) U(n)
create table zerr.zp (id number, n number) partition by range (id) (partition p1 values less than (10), partition p2 values less than (20));
create table zerr.zx (id number, n number);
insert into zerr.zx values (1, 1);
alter table zerr.zp add constraint a1 unique (id);
alter table zerr.zx add constraint b1 unique (id);
alter table zerr.zx add constraint b2 unique (n);
alter table zerr.zp exchange partition p1 with table zerr.zx;
drop table zerr.zx purge;
drop table zerr.zp purge;
prompt == U2: U(id) U(n) / U(id)
create table zerr.zp (id number, n number) partition by range (id) (partition p1 values less than (10), partition p2 values less than (20));
create table zerr.zx (id number, n number);
insert into zerr.zx values (1, 1);
alter table zerr.zp add constraint a1 unique (id);
alter table zerr.zp add constraint a2 unique (n);
alter table zerr.zx add constraint b1 unique (id);
alter table zerr.zp exchange partition p1 with table zerr.zx;
drop table zerr.zx purge;
drop table zerr.zp purge;
prompt == U3: U(id) / U(n)
create table zerr.zp (id number, n number) partition by range (id) (partition p1 values less than (10), partition p2 values less than (20));
create table zerr.zx (id number, n number);
insert into zerr.zx values (1, 1);
alter table zerr.zp add constraint a1 unique (id);
alter table zerr.zx add constraint b1 unique (n);
alter table zerr.zp exchange partition p1 with table zerr.zx;
alter table zerr.zp exchange partition p1 with table zerr.zx excluding indexes;
alter table zerr.zp exchange partition p1 with table zerr.zx without validation;
drop table zerr.zx purge;
drop table zerr.zp purge;
prompt == U4: U(id) disabled / U(n)
create table zerr.zp (id number, n number) partition by range (id) (partition p1 values less than (10), partition p2 values less than (20));
create table zerr.zx (id number, n number);
insert into zerr.zx values (1, 1);
alter table zerr.zp add constraint a1 unique (id) disable;
alter table zerr.zx add constraint b1 unique (n);
alter table zerr.zp exchange partition p1 with table zerr.zx;
drop table zerr.zx purge;
drop table zerr.zp purge;
prompt == U5: U(id) / U(n) disabled
create table zerr.zp (id number, n number) partition by range (id) (partition p1 values less than (10), partition p2 values less than (20));
create table zerr.zx (id number, n number);
insert into zerr.zx values (1, 1);
alter table zerr.zp add constraint a1 unique (id);
alter table zerr.zx add constraint b1 unique (n) disable;
alter table zerr.zp exchange partition p1 with table zerr.zx;
drop table zerr.zx purge;
drop table zerr.zp purge;
prompt == U6: U(id) disabled / U(n) disabled
create table zerr.zp (id number, n number) partition by range (id) (partition p1 values less than (10), partition p2 values less than (20));
create table zerr.zx (id number, n number);
insert into zerr.zx values (1, 1);
alter table zerr.zp add constraint a1 unique (id) disable;
alter table zerr.zx add constraint b1 unique (n) disable;
alter table zerr.zp exchange partition p1 with table zerr.zx;
drop table zerr.zx purge;
drop table zerr.zp purge;
prompt == U7: PK(id) / PK(n)
create table zerr.zp (id number, n number) partition by range (id) (partition p1 values less than (10), partition p2 values less than (20));
create table zerr.zx (id number, n number);
insert into zerr.zx values (1, 1);
alter table zerr.zp add constraint a1 primary key (id);
alter table zerr.zx modify id not null;
alter table zerr.zx add constraint b1 primary key (n);
alter table zerr.zp exchange partition p1 with table zerr.zx;
drop table zerr.zx purge;
drop table zerr.zp purge;
prompt == U8: U(id) not null / PK(id)
create table zerr.zp (id number, n number) partition by range (id) (partition p1 values less than (10), partition p2 values less than (20));
create table zerr.zx (id number, n number);
insert into zerr.zx values (1, 1);
alter table zerr.zp modify id not null;
alter table zerr.zp add constraint a1 unique (id);
alter table zerr.zx add constraint b1 primary key (id);
alter table zerr.zp exchange partition p1 with table zerr.zx;
drop table zerr.zx purge;
drop table zerr.zp purge;
prompt == U9: U(id) novalidate / none
create table zerr.zp (id number, n number) partition by range (id) (partition p1 values less than (10), partition p2 values less than (20));
create table zerr.zx (id number, n number);
insert into zerr.zx values (1, 1);
alter table zerr.zp add constraint a1 unique (id) enable novalidate;
alter table zerr.zp exchange partition p1 with table zerr.zx;
alter table zerr.zp exchange partition p1 with table zerr.zx without validation;
drop table zerr.zx purge;
drop table zerr.zp purge;
prompt == U10: none / U(id) novalidate
create table zerr.zp (id number, n number) partition by range (id) (partition p1 values less than (10), partition p2 values less than (20));
create table zerr.zx (id number, n number);
insert into zerr.zx values (1, 1);
alter table zerr.zx add constraint b1 unique (id) enable novalidate;
alter table zerr.zp exchange partition p1 with table zerr.zx;
alter table zerr.zp exchange partition p1 with table zerr.zx without validation;
drop table zerr.zx purge;
drop table zerr.zp purge;
prompt == U11: U(id) disable validate / none
create table zerr.zp (id number, n number) partition by range (id) (partition p1 values less than (10), partition p2 values less than (20));
create table zerr.zx (id number, n number);
insert into zerr.zx values (1, 1);
alter table zerr.zp add constraint a1 unique (id) disable validate;
alter table zerr.zp exchange partition p1 with table zerr.zx;
alter table zerr.zp exchange partition p1 with table zerr.zx without validation;
drop table zerr.zx purge;
drop table zerr.zp purge;
prompt == U12: U(id) disable validate / U(id)
create table zerr.zp (id number, n number) partition by range (id) (partition p1 values less than (10), partition p2 values less than (20));
create table zerr.zx (id number, n number);
insert into zerr.zx values (1, 1);
alter table zerr.zp add constraint a1 unique (id) disable validate;
alter table zerr.zx add constraint b1 unique (id);
alter table zerr.zp exchange partition p1 with table zerr.zx;
alter table zerr.zp exchange partition p1 with table zerr.zx without validation;
drop table zerr.zx purge;
drop table zerr.zp purge;
prompt == U13: U(id) disable validate / U(n)
create table zerr.zp (id number, n number) partition by range (id) (partition p1 values less than (10), partition p2 values less than (20));
create table zerr.zx (id number, n number);
insert into zerr.zx values (1, 1);
alter table zerr.zp add constraint a1 unique (id) disable validate;
alter table zerr.zx add constraint b1 unique (n);
alter table zerr.zp exchange partition p1 with table zerr.zx;
alter table zerr.zp exchange partition p1 with table zerr.zx without validation;
drop table zerr.zx purge;
drop table zerr.zp purge;
prompt == C1: n > 0 / N>0
create table zerr.zp (id number, n number) partition by range (id) (partition p1 values less than (10), partition p2 values less than (20));
create table zerr.zx (id number, n number);
insert into zerr.zx values (1, 1);
alter table zerr.zp add check (n > 0);
alter table zerr.zx add check (N>0);
alter table zerr.zp exchange partition p1 with table zerr.zx;
drop table zerr.zx purge;
drop table zerr.zp purge;
prompt == C2: n > 0 disabled / none
create table zerr.zp (id number, n number) partition by range (id) (partition p1 values less than (10), partition p2 values less than (20));
create table zerr.zx (id number, n number);
insert into zerr.zx values (1, 1);
alter table zerr.zp add check (n > 0) disable;
alter table zerr.zp exchange partition p1 with table zerr.zx;
drop table zerr.zx purge;
drop table zerr.zp purge;
prompt == C3: none / n > 0 disabled
create table zerr.zp (id number, n number) partition by range (id) (partition p1 values less than (10), partition p2 values less than (20));
create table zerr.zx (id number, n number);
insert into zerr.zx values (1, 1);
alter table zerr.zx add check (n > 0) disable;
alter table zerr.zp exchange partition p1 with table zerr.zx;
drop table zerr.zx purge;
drop table zerr.zp purge;
prompt == C4: n > 0 / n > 0 disabled
create table zerr.zp (id number, n number) partition by range (id) (partition p1 values less than (10), partition p2 values less than (20));
create table zerr.zx (id number, n number);
insert into zerr.zx values (1, 1);
alter table zerr.zp add check (n > 0);
alter table zerr.zx add check (n > 0) disable;
alter table zerr.zp exchange partition p1 with table zerr.zx;
drop table zerr.zx purge;
drop table zerr.zp purge;
prompt == C5: n > 0 novalidate / n > 0
create table zerr.zp (id number, n number) partition by range (id) (partition p1 values less than (10), partition p2 values less than (20));
create table zerr.zx (id number, n number);
insert into zerr.zx values (1, 1);
alter table zerr.zp add check (n > 0) enable novalidate;
alter table zerr.zx add check (n > 0);
alter table zerr.zp exchange partition p1 with table zerr.zx;
drop table zerr.zx purge;
drop table zerr.zp purge;
prompt == C6: n > 0 twice / once
create table zerr.zp (id number, n number) partition by range (id) (partition p1 values less than (10), partition p2 values less than (20));
create table zerr.zx (id number, n number);
insert into zerr.zx values (1, 1);
alter table zerr.zp add check (n > 0);
alter table zerr.zp add check (n > 0);
alter table zerr.zx add check (n > 0);
alter table zerr.zp exchange partition p1 with table zerr.zx;
drop table zerr.zx purge;
drop table zerr.zp purge;
prompt == C7: n > 0, id > 0 / id > 0, n > 0
create table zerr.zp (id number, n number) partition by range (id) (partition p1 values less than (10), partition p2 values less than (20));
create table zerr.zx (id number, n number);
insert into zerr.zx values (1, 1);
alter table zerr.zp add check (n > 0);
alter table zerr.zp add check (id > 0);
alter table zerr.zx add check (id > 0);
alter table zerr.zx add check (n > 0);
alter table zerr.zp exchange partition p1 with table zerr.zx;
drop table zerr.zx purge;
drop table zerr.zp purge;
prompt == C8: n is not null check / not null
create table zerr.zp (id number, n number) partition by range (id) (partition p1 values less than (10), partition p2 values less than (20));
create table zerr.zx (id number, n number);
insert into zerr.zx values (1, 1);
alter table zerr.zp add check (n is not null);
alter table zerr.zx modify n not null;
alter table zerr.zp exchange partition p1 with table zerr.zx;
drop table zerr.zx purge;
drop table zerr.zp purge;
prompt == C9: n is not null check / none
create table zerr.zp (id number, n number) partition by range (id) (partition p1 values less than (10), partition p2 values less than (20));
create table zerr.zx (id number, n number);
insert into zerr.zx values (1, 1);
alter table zerr.zp add check (n is not null);
alter table zerr.zp exchange partition p1 with table zerr.zx;
drop table zerr.zx purge;
drop table zerr.zp purge;
prompt == N1: null value
create table zerr.zp (id number, n number) partition by range (id) (partition p1 values less than (10), partition p2 values less than (20));
create table zerr.zx (id number, n number);
insert into zerr.zx values (1, 1);
alter table zerr.zp modify n not null;
update zerr.zx set n = null;
alter table zerr.zp exchange partition p1 with table zerr.zx;
alter table zerr.zp exchange partition p1 with table zerr.zx without validation;
select count(*) from zerr.zp;
drop table zerr.zx purge;
drop table zerr.zp purge;
prompt == N2: not null disabled / none
create table zerr.zp (id number, n number) partition by range (id) (partition p1 values less than (10), partition p2 values less than (20));
create table zerr.zx (id number, n number);
insert into zerr.zx values (1, 1);
alter table zerr.zp add constraint a1 check (n is not null) disable;
alter table zerr.zp exchange partition p1 with table zerr.zx;
drop table zerr.zx purge;
drop table zerr.zp purge;
prompt == N3: none / not null novalidate
create table zerr.zp (id number, n number) partition by range (id) (partition p1 values less than (10), partition p2 values less than (20));
create table zerr.zx (id number, n number);
insert into zerr.zx values (1, 1);
alter table zerr.zx modify n not null enable novalidate;
alter table zerr.zp exchange partition p1 with table zerr.zx;
drop table zerr.zx purge;
drop table zerr.zp purge;
drop user zerr cascade;
exit
