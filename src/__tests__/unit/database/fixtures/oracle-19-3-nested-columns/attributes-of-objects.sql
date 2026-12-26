set lines 170 pages 100 tab off
create user zcu identified by "Zcu_12345" default tablespace users quota unlimited on users;
grant create session, create table, create type to zcu;
connect zcu/Zcu_12345
create type nt as table of number(3);
/
create type va as varray(3) of varchar2(5);
/
create type ob1 as object (b varchar2(10), c date);
/
create type ob as object (id number, tags nt, x ob1, v va);
/
create type obs as table of ob1;
/
create type big as varray(1000) of varchar2(100);
/
create table t (id number, o ob, z number, n nt, y ob1, bb big, w obs) nested table n store as t_n nested table o.tags store as t_t nested table w store as t_w;
alter table t add (q ob1, r number);
create index i1 on t (upper(o.x.b));
create index i2 on t (o.x.b);
col table_name format a8
col column_name format a20
col data_type format a10
col data_default format a12
col qualified_col_name format a26
select table_name, column_name, data_type, data_type_owner, data_length, data_precision p, column_id, hidden_column h, virtual_column v, segment_column_id s, internal_column_id i from user_tab_cols order by 1, i;
select column_name, qualified_col_name, nullable from user_tab_cols where table_name = 'T' order by internal_column_id;
select table_name, column_name, segment_name from user_lobs;
select index_name, column_name from user_ind_columns order by 1;
select index_name, column_expression from user_ind_expressions;
select parent_table_column, type_name, lob_name from user_varrays;
select column_name, internal_column_id i, segment_column_id s from user_tab_cols where table_name = 'T' order by i;
insert into t (id, o) values (1, ob(1, nt(1), ob1('a', sysdate), va()));
insert into t (id, o) values (2, ob(1, nt(1), null, va()));
insert into t (id, o) values (3, ob(1, null, null, null));
commit;
select t.o.x.b from t;
select id from t where o.x.b = 'a';
select id from t t where t.o.x.b = 'a';
select t.id, t.o.id, t.o.v from t t order by t.o.id, 1;
select id from t t where t.o.tags is null;
select zcu.t.o.id from t;
update t set o.id = 4;
update t t set t.o.id = 4, t.o.x = ob1('z', null) where id = 1;
update t t set t.o.x.b = 'yy' where id = 1;
update t t set t.o.x.b = 'yy' where id = 2;
update t t set t.o.x.b = 'yyyyyyyyyyyyyyyyyyyyy' where id = 1;
update t t set t.o.zz = 1;
update t t set t.id.zz = 1;
update t t set t.o.tags = nt(4, 5) where id = 3;
select o from t order by id;
select id from t t where t.o.x is null order by 1;
select id, o from t t where o is null;
select count(*) from t t group by t.o.id order by 1;
connect / as sysdba
drop user zcu cascade;
