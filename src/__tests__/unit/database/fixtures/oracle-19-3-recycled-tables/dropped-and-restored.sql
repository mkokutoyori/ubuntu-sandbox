set lines 170 pages 100 tab off
col object_name format a32
col original_name format a14
col owner format a8
col column_name format a12
col name format a32
col table_name format a32
col index_name format a32
col trigger_name format a32
col constraint_name format a32
col synonym_name format a14
col referenced_name format a32
create user zcu identified by "Zcu_12345" default tablespace users quota unlimited on users;
grant create session, create table, create view, create synonym, create sequence, create procedure, create trigger to zcu;
connect zcu/Zcu_12345
create table t (id number constraint t_pk primary key, b varchar2(10) constraint t_b_nn not null, c number constraint t_c_ck check (c > 0), d number);
create index t_b_i on t (b);
create index t_f_i on t (upper(b));
create table parent (id number primary key);
alter table t add constraint t_fk foreign key (d) references parent (id);
create table child (id number primary key, tid number constraint child_fk references t (id));
create trigger t_bir before insert on t for each row begin null; end;
/
create view v as select id, b from t;
create synonym s for t;
create procedure p is n number; begin select count(*) into n from t; end;
/
comment on table t is 'the table';
comment on column t.b is 'the column';
insert into t (id, b, c) values (1, 'one', 1);
commit;
drop table t;
drop table t cascade constraints;
select regexp_replace(object_name, 'BIN\$.*', 'BIN') object_name, original_name, operation, type, ts_name, can_undrop, can_purge, partition_name from user_recyclebin order by type, original_name;
select regexp_replace(regexp_replace(object_name, 'BIN\$.*', 'BIN'), 'SYS_C00[1-9]\d+', 'SYS_C') object_name, object_type, status from user_objects order by object_type, object_name;
select regexp_replace(regexp_replace(index_name, 'BIN\$.*', 'BIN'), 'SYS_C00[1-9]\d+', 'SYS_C') index_name, regexp_replace(table_name, 'BIN\$.*', 'BIN') table_name, dropped from user_indexes order by 1, 2;
select regexp_replace(trigger_name, 'BIN\$.*', 'BIN') trigger_name, regexp_replace(table_name, 'BIN\$.*', 'BIN') table_name, status from user_triggers;
select regexp_replace(regexp_replace(constraint_name, 'BIN\$.*', 'BIN'), 'SYS_C00[1-9]\d+', 'SYS_C') constraint_name, constraint_type, regexp_replace(table_name, 'BIN\$.*', 'BIN') table_name, status, invalid, regexp_replace(regexp_replace(index_name, 'BIN\$.*', 'BIN'), 'SYS_C00[1-9]\d+', 'SYS_C') index_name from user_constraints order by 3, 2, 1;
select regexp_replace(table_name, 'BIN\$.*', 'BIN') table_name, table_type, comments from user_tab_comments order by 1;
select regexp_replace(table_name, 'BIN\$.*', 'BIN') table_name, dropped from user_tables order by 1;
select regexp_replace(constraint_name, 'BIN\$.*', 'BIN') constraint_name, regexp_replace(table_name, 'BIN\$.*', 'BIN') table_name, column_name, position from user_cons_columns where table_name not in ('CHILD', 'PARENT') order by 3;
select count(*) from user_constraints where index_owner is null and index_name is not null;
flashback table t to before drop;
select regexp_replace(regexp_replace(object_name, 'BIN\$.*', 'BIN'), 'SYS_C00[1-9]\d+', 'SYS_C') object_name, object_type, status from user_objects order by object_type, object_name;
select regexp_replace(regexp_replace(index_name, 'BIN\$.*', 'BIN'), 'SYS_C00[1-9]\d+', 'SYS_C') index_name, table_name, uniqueness, status, dropped from user_indexes order by table_name, uniqueness, 1;
select regexp_replace(trigger_name, 'BIN\$.*', 'BIN') trigger_name, table_name, status from user_triggers;
select regexp_replace(regexp_replace(constraint_name, 'BIN\$.*', 'BIN'), 'SYS_C00[1-9]\d+', 'SYS_C') constraint_name, constraint_type, table_name, status, invalid, regexp_replace(regexp_replace(index_name, 'BIN\$.*', 'BIN'), 'SYS_C00[1-9]\d+', 'SYS_C') index_name from user_constraints order by 3, 2, 1;
select table_name, table_type, comments from user_tab_comments order by 1;
select count(*) from user_recyclebin;
insert into t (id, b, c) values (2, 'two', 1);
select * from t order by id;
insert into t (id, b, c) values (3, null, 1);
select * from v order by id;
select * from s order by id;
execute p
select object_name, object_type, status from user_objects where object_name in ('V', 'S', 'P', 'T') order by 2, 1;
connect / as sysdba
drop user zcu cascade;
