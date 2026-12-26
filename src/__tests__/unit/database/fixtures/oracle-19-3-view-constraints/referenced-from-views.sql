set lines 170 pages 100
col constraint_name for a10
col table_name for a8
col r_constraint_name for a10
create user zerr identified by "Zerr#2026x" quota unlimited on users;
grant create session, create table, create view to zerr;
connect zerr/"Zerr#2026x"
create table t (a number constraint tpk primary key, b number constraint tuq unique, c varchar2(10));
create table s (b number);
create view v as select a, b, c from t;
alter view v add constraint v5 foreign key (a) references t (a) disable novalidate;
alter table t drop constraint tpk;
alter table t drop constraint tpk cascade;
select constraint_name, r_constraint_name from user_constraints where table_name = 'V' order by 1;
alter view v add constraint v6 foreign key (b) references t (b) disable novalidate;
drop table t;
create table t (a number, b number, c varchar2(10));
select constraint_name, r_constraint_name from user_constraints where table_name = 'V' order by 1;
alter view v compile;
alter view v add constraint vb unique (b) disable novalidate;
alter table s add constraint sfk foreign key (b) references v (b);
alter table s add constraint sfk foreign key (b) references v (b) disable novalidate;
alter table s add constraint sfk foreign key (b) references v (b) rely disable novalidate;
select constraint_name, table_name, r_constraint_name, view_related from user_constraints order by 1;
drop table t;
select status from user_objects where object_name = 'V';
alter view v add constraint va unique (a) disable novalidate;
select constraint_name, r_constraint_name from user_constraints where table_name = 'V' order by 1;
create table t (a number, b number, c varchar2(10));
alter view v add constraint vz unique (c) disable novalidate;
select constraint_name, r_constraint_name from user_constraints where table_name = 'V' order by 1;
create view v0 (a, b unique disable novalidate) as select a, b from t;
create or replace view v0 as select a, b from t;
select count(*) from user_constraints where table_name = 'V0';
drop view v;
drop view v cascade constraints;
select constraint_name, table_name, r_constraint_name, view_related from user_constraints order by 1;
connect / as sysdba
drop user zerr cascade;
exit
