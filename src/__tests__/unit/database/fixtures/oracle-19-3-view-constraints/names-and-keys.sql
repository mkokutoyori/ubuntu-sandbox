set lines 170 pages 100
col constraint_name for a10
col table_name for a8
col column_name for a10
col r_constraint_name for a10
create user zerr identified by "Zerr#2026x" quota unlimited on users;
grant create session, create table, create view to zerr;
connect zerr/"Zerr#2026x"
create table t (a number constraint tpk primary key, b number constraint tuq unique, c varchar2(10));
create view v as select a, b, c from t;
create view w as select a, b, c from t;
prompt == names and keys
alter view v add constraint tpk primary key (a) disable novalidate;
alter view v add constraint v1 unique (a, b) disable novalidate;
alter view v add constraint v2 unique (a, b) disable novalidate;
alter view v add constraint v3 unique (b, a) disable novalidate;
alter view v add constraint v4 primary key (a, b) disable novalidate;
alter view v add constraint v5 foreign key (a) references t (a) disable novalidate;
alter view v add constraint v6 foreign key (a) references t disable novalidate;
alter view v add constraint v7 foreign key (a) references w (a) disable novalidate;
alter view v add constraint v8 foreign key (a) references nope (a) disable novalidate;
alter view v add constraint v9 foreign key (a, b) references t (a) disable novalidate;
alter view v add constraint vv unique (c) rely disable novalidate;
alter view v add constraint vq unique (c) disable novalidate rely;
alter view v add constraint vw unique (a, a) disable novalidate;
alter view v add constraint vx unique (c) disable validate;
alter view v add (constraint vy unique (b) disable novalidate);
alter table t add constraint tfk foreign key (a) references v (a);
alter table t add constraint tfk foreign key (a) references v (a) disable novalidate;
alter table t add constraint v1 check (a > 0);
select constraint_name, constraint_type, rely, r_constraint_name, delete_rule, generated from user_constraints where table_name = 'V' and constraint_name not like 'SYS%' order by 1;
select constraint_type, rely, r_constraint_name, generated from user_constraints where table_name = 'V' and constraint_name like 'SYS%' order by 1;
alter view v modify constraint nope rely;
alter view v modify constraint v1 norely;
alter view v modify primary key rely;
alter view v modify unique (a, b) rely;
alter view v modify unique (c) norely;
select constraint_name, rely from user_constraints where table_name = 'V' and constraint_name not like 'SYS%' order by 1;
alter view v rename constraint v1 to vr;
alter view v drop primary key;
alter view v drop primary key;
alter view v drop unique (a, b);
alter view v drop constraint v5;
drop table t cascade constraints;
select constraint_name, r_constraint_name from user_constraints where table_name = 'V' and constraint_name not like 'SYS%' order by 1;
alter view v compile;
alter view v add constraint va unique (b) disable novalidate;
prompt == written with the view
create table t (a number, b number);
create view c1 (x primary key disable novalidate, y unique disable) as select a, b from t;
select constraint_type, status, validated, generated from user_constraints where table_name = 'C1' order by 1;
select column_name, position from user_cons_columns where table_name = 'C1' order by 1;
create view c2 (x primary key, y) as select a, b from t;
create view c3 (x, y, constraint c3pk primary key (z) disable) as select a, b from t;
create view c4 (x, constraint c4pk primary key (x) disable) as select a, b from t;
create view c5 (constraint c5pk primary key (a) disable) as select a, b from t;
create view c6 (x not null, y) as select a, b from t;
create view c7 (x constraint c7fk references c1 (x) disable novalidate, y) as select a, b from t;
create view c8 (x constraint c8pk primary key rely disable novalidate, y constraint c8pk unique disable) as select a, b from t;
select constraint_name, constraint_type, nvl2(r_constraint_name, 'set', 'none') r from user_constraints where table_name in ('C5', 'C7', 'C8') order by 1;
connect / as sysdba
drop user zerr cascade;
exit
